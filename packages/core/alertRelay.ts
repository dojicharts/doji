import { isArmed } from '../shared/alerts'
import { withHistory } from '../shared/alertHistory'
import { afterFiring, expiredAlert, withoutAlert } from '../shared/drawings'
import type { AlertEvent, AppState, Drawing } from '../shared/types'
import type { AlertMonitor, DailyCloses } from './alertMonitor'
import { type AlertPlan, type FiredElsewhere, planOf } from './alertPlan'
import type { AlertWatch } from './ports'
import { type SaveOutcome, isUnreadableState } from './stateStore'

type RelayDeps = {
  watch: AlertWatch
  read: () => Promise<AppState>
  save: (state: AppState, baseRev: number) => Promise<SaveOutcome>
  closes: (symbol: string) => Promise<DailyCloses | null>
  chat?: () => Promise<string | null>
  announce: (alerts: AlertEvent[]) => void
  now: () => Date
  every: (run: () => void, ms: number) => () => void
}

const TICK_MS = 60_000
const SAVE_ATTEMPTS = 3
const CLOSES_KEEP_MS = 10 * 60_000

const twoDigits = (value: number): string => String(value).padStart(2, '0')

const dayOf = (date: Date): string => `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`

const mapLines = (state: AppState, change: (symbol: string, drawing: Drawing) => Drawing): AppState => {
  let changed = false
  const lines = Object.fromEntries(
    Object.entries(state.lines).map(([symbol, drawings]) => [
      symbol,
      drawings.map((drawing) => {
        const next = change(symbol, drawing)
        if (next !== drawing) changed = true
        return next
      }),
    ]),
  )
  return changed ? { ...state, lines } : state
}

export const recordFired = (state: AppState, fired: FiredElsewhere[], today: string): AppState | null => {
  const known = new Set(state.alertHistory.map((event) => event.id))
  const fresh = fired.filter((item) => !known.has(item.event.id))
  let next = state
  if (fresh.length > 0) {
    next = { ...next, alertHistory: withHistory(next.alertHistory, fresh.map((item) => item.event)) }
    next = mapLines(next, (symbol, drawing) => {
      const days = fresh.filter((item) => item.drawingId === drawing.id && item.event.symbol === symbol).map((item) => item.day)
      return days.length > 0 && isArmed(drawing) ? afterFiring(drawing, days.reduce((latest, day) => (day > latest ? day : latest))) : drawing
    })
    const disarmed = fresh.filter((item) => item.alertId !== undefined)
    if (disarmed.length > 0) {
      next = {
        ...next,
        indicatorAlerts: Object.fromEntries(
          Object.entries(next.indicatorAlerts).map(([symbol, alerts]) => [
            symbol,
            alerts.map((alert) =>
              alert.armed && disarmed.some((item) => item.alertId === alert.id && item.event.symbol === symbol) ? { ...alert, armed: false } : alert,
            ),
          ]),
        ),
      }
    }
  }
  next = mapLines(next, (_symbol, drawing) => (expiredAlert(drawing, today) ? withoutAlert(drawing) : drawing))
  return next === state ? null : next
}

export const createAlertRelay = (deps: RelayDeps): AlertMonitor => {
  const { watch } = deps
  let state: AppState | null = null
  let known = false
  let lastPlan: string | null = null
  let needsPending = true
  let cleanedOn: string | null = null
  let queue: Promise<unknown> = Promise.resolve()
  let stopEvery: (() => void) | null = null
  let unlisten: (() => void) | null = null
  const announced = new Set<string>()
  const closesSentAt = new Map<string, number>()

  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work)
    queue = next.catch(() => undefined)
    return next
  }

  const chatOf = async (): Promise<string | null> => (deps.chat ? await deps.chat().catch(() => null) : null)

  const planFor = async (current: AppState): Promise<AlertPlan> => planOf(current, await chatOf())

  const sendCloses = async (symbols: string[]): Promise<void> => {
    const now = deps.now().getTime()
    ;[...closesSentAt.keys()].filter((symbol) => !symbols.includes(symbol)).forEach((symbol) => closesSentAt.delete(symbol))
    for (const symbol of symbols) {
      const sentAt = closesSentAt.get(symbol)
      if (sentAt !== undefined && now - sentAt < CLOSES_KEEP_MS) continue
      closesSentAt.set(symbol, now)
      const daily = await deps.closes(symbol).catch(() => null)
      await watch.closes(symbol, daily).catch(() => closesSentAt.delete(symbol))
    }
  }

  const sync = async (current: AppState): Promise<void> => {
    const plan = await planFor(current)
    const json = JSON.stringify(plan)
    if (json !== lastPlan) {
      lastPlan = json
      await watch.plan(plan).catch(() => {
        lastPlan = null
      })
    }
    await sendCloses([...new Set(plan.indicators.map((indicator) => indicator.symbol))])
  }

  const acknowledge = async (fired: FiredElsewhere[], plan: AlertPlan): Promise<void> => {
    lastPlan = JSON.stringify(plan)
    await watch.recorded(fired.map((item) => item.event.id), plan).catch(() => {
      lastPlan = null
      needsPending = true
    })
  }

  const announceNew = (events: AlertEvent[]): void => {
    const fresh = events.filter((event) => !announced.has(event.id))
    if (fresh.length === 0) return
    fresh.forEach((event) => announced.add(event.id))
    deps.announce(fresh)
  }

  const heard = (current: AppState, fired: FiredElsewhere[]): AlertEvent[] => {
    const known = new Set(current.alertHistory.map((event) => event.id))
    return fired.map((item) => item.event).filter((event) => !known.has(event.id))
  }

  const stateSaved = (next: AppState): void => {
    state = next
    known = true
    enqueue(async () => {
      if (state) await sync(state)
    }).catch(() => undefined)
  }

  const record = async (fired: FiredElsewhere[]): Promise<void> => {
    const today = dayOf(deps.now())
    let unheard: AlertEvent[] = fired.map((item) => item.event)
    for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
      let fresh: AppState
      try {
        fresh = await deps.read()
      } catch (error) {
        if (fired.length > 0) {
          announceNew(unheard)
          needsPending = true
        }
        return
      }
      unheard = heard(fresh, fired)
      const next = recordFired(fresh, fired, today)
      if (next === null) {
        needsPending = false
        announceNew(unheard)
        if (fired.length > 0) await acknowledge(fired, await planFor(fresh))
        return
      }
      let outcome: SaveOutcome
      try {
        outcome = await deps.save(next, fresh.rev)
      } catch {
        continue
      }
      if (!outcome.ok) continue
      const saved = { ...next, rev: outcome.rev }
      needsPending = false
      stateSaved(saved)
      announceNew(unheard)
      if (fired.length > 0) {
        await acknowledge(fired, await planFor(saved))
      }
      return
    }
    if (fired.length > 0) {
      announceNew(unheard)
      needsPending = true
    }
  }

  const load = async (): Promise<void> => {
    try {
      const read = await deps.read()
      stateSaved(read)
    } catch (error) {
      if (!isUnreadableState(error)) throw error
      if (error.readable && !state) {
        state = error.readable
        enqueue(async () => {
          if (state) await sync(state)
        }).catch(() => undefined)
      }
    }
  }

  const retryPending = async (): Promise<void> => {
    const pending = await watch.pending()
    if (pending.length > 0 || needsPending) await record(pending)
  }

  const tick = (): void => {
    enqueue(async () => {
      if (!known) await load().catch(() => undefined)
      if (state) await sync(state)
      await retryPending()
      const today = dayOf(deps.now())
      if (known && cleanedOn !== today) {
        cleanedOn = today
        await record([])
      }
    }).catch(() => undefined)
  }

  const start = async (): Promise<void> => {
    unlisten = watch.onFired((fired) => {
      enqueue(() => record(fired)).catch(() => undefined)
    })
    stopEvery = deps.every(tick, TICK_MS)
    await enqueue(async () => {
      await load().catch(() => undefined)
      if (state) await sync(state)
      try {
        await retryPending()
      } catch {
        needsPending = true
      }
    })
  }

  const stop = (): void => {
    unlisten?.()
    unlisten = null
    stopEvery?.()
    stopEvery = null
  }

  const settled = async (): Promise<void> => {
    let current = queue
    await current
    while (current !== queue) {
      current = queue
      await current
    }
  }

  return { start, stateSaved, check: async () => [], settled, stop }
}
