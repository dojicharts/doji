import { type FiredAlert, alertLevels, armedSymbols, createAlertWatcher, isLive, latestPrice } from '../shared/alerts'
import { withHistory } from '../shared/alertHistory'
import { afterFiring, expiredAlert, withoutAlert } from '../shared/drawings'
import { type IndicatorHit, createIndicatorWatcher, indicatorLabel, sessionDayOf, withLivePrice } from '../shared/indicatorAlerts'
import { tradesEveryDay } from '../shared/symbols'
import type { AlertEvent, AppState, Drawing, LiveTick, Quote } from '../shared/types'
import { type SaveOutcome, type StateStore, isUnreadableState } from './stateStore'
import { createReturnGuard } from './yahooReturn'

type MonitorDeps = {
  read: () => Promise<AppState>
  save: (state: AppState, baseRev: number) => Promise<SaveOutcome>
  join: (symbols: string[], send: (ticks: LiveTick[]) => void) => () => void
  quotes: (symbols: string[]) => Promise<Quote[]>
  closes?: (symbol: string) => Promise<DailyCloses | null>
  announce: (alerts: AlertEvent[]) => void
  // The mark of the Telegram chat this computer tells, kept in each alert it records.
  chat?: () => Promise<string | null>
  now: () => Date
  every: (run: () => void, ms: number) => () => void
  newId: () => string
}

export type DailyCloses = { closes: number[]; lastDay: string; timezone?: string; everyDay?: boolean }

export type AlertMonitor = {
  start: () => Promise<void>
  stateSaved: (state: AppState) => void
  check: (prices: Record<string, number>) => Promise<AlertEvent[]>
  settled: () => Promise<void>
  stop: () => void
}

// Saves that tell what they leave written. One that a newer save had overtaken says nothing about the settings now.
export const followSaves =
  (save: StateStore['save'], written: (state: AppState) => void): StateStore['save'] =>
  async (state, baseRev, by) => {
    const outcome = await save(state, baseRev, by)
    if (outcome.ok && !outcome.superseded) written({ ...state, rev: outcome.rev })
    return outcome
  }

const POLL_MS = 30_000
const SAVE_ATTEMPTS = 3
const CLOSES_KEEP_MS = 10 * 60_000

const twoDigits = (value: number): string => String(value).padStart(2, '0')

const dayOf = (date: Date): string => `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`

type Outcome = { hits: FiredAlert[]; indicatorHits: IndicatorHit[]; events: AlertEvent[]; today: string }

// `unwritable`: the settings file cannot be read, so nothing can be written down in it.
type Recorded = { state: AppState | null; events: AlertEvent[]; unwritable?: true }

const firedOn = (hit: FiredAlert, symbol: string, drawing: Drawing, today: string): boolean =>
  hit.symbol === symbol && hit.drawingId === drawing.id && alertLevels(drawing, today, tradesEveryDay(symbol)).some((level) => level === hit.level)

const hasExpired = (state: AppState, today: string): boolean =>
  Object.values(state.lines).some((drawings) => drawings.some((drawing) => expiredAlert(drawing, today)))

const afterOutcome = (state: AppState, { hits, indicatorHits, events, today }: Outcome): AppState => ({
  ...state,
  alertHistory: withHistory(state.alertHistory, events),
  indicatorAlerts: Object.fromEntries(
    Object.entries(state.indicatorAlerts).map(([symbol, alerts]) => [
      symbol,
      alerts.map((alert) => (indicatorHits.some((hit) => hit.symbol === symbol && hit.alertId === alert.id) ? { ...alert, armed: false } : alert)),
    ]),
  ),
  lines: Object.fromEntries(
    Object.entries(state.lines).map(([symbol, drawings]) => [
      symbol,
      drawings.map((drawing) => {
        if (expiredAlert(drawing, today)) return withoutAlert(drawing)
        return hits.some((hit) => firedOn(hit, symbol, drawing, today)) ? afterFiring(drawing, today) : drawing
      }),
    ]),
  ),
})

const textOf = (state: AppState, hit: FiredAlert): string | null => {
  const drawing = state.lines[hit.symbol]?.find((candidate) => candidate.id === hit.drawingId)
  return drawing && 'text' in drawing && drawing.text ? drawing.text : null
}

const stillArmed = (current: AppState | null, hit: IndicatorHit): boolean =>
  current?.indicatorAlerts[hit.symbol]?.some((alert) => alert.id === hit.alertId && alert.armed) ?? false

const stillSet = (current: AppState, hit: FiredAlert, today: string): boolean =>
  current.lines[hit.symbol]?.some((drawing) => drawing.id === hit.drawingId && isLive(drawing, today)) ?? false

// Only the alerts that could still fire in the state they are recorded on, which may have replaced theirs.
const standingIn = (current: AppState, { hits, indicatorHits, events, today }: Outcome): Outcome => {
  const lines = hits.map((hit) => stillSet(current, hit, today))
  const others = indicatorHits.map((hit) => stillArmed(current, hit))
  const standing = [...lines, ...others]
  return {
    today,
    hits: hits.filter((_hit, index) => lines[index]),
    indicatorHits: indicatorHits.filter((_hit, index) => others[index]),
    events: events.filter((_event, index) => standing[index]),
  }
}

const indicatorSymbols = (state: AppState): string[] =>
  Object.entries(state.indicatorAlerts)
    .filter(([, alerts]) => alerts.some((alert) => alert.armed))
    .map(([symbol]) => symbol)

const watchedSymbols = (state: AppState): string[] => [...new Set([...armedSymbols(state.lines), ...indicatorSymbols(state)])]

export const createAlertMonitor = (deps: MonitorDeps): AlertMonitor => {
  const watcher = createAlertWatcher()
  const indicators = createIndicatorWatcher()
  // A backup's prices are shown and never judge an alert. These keep an older one of Yahoo from judging what it should not.
  const guard = createReturnGuard()
  const tickedAt = new Map<string, number>()
  // The symbols with a price judged since they began to be watched.
  const priced = new Set<string>()
  // Per symbol, the latest time a live tick of before a price of a backup can have.
  const outdatedAt = new Map<string, number>()
  let joining = false
  const kept = new Map<string, { at: number; daily: DailyCloses | null }>()
  let state: AppState | null = null
  // Whether the settings have been read in full or told by a save, and how many times they have been told.
  let known = false
  let told = 0
  let watched = ''
  let leave: (() => void) | null = null
  let stopPolling: (() => void) | null = null
  let queue: Promise<unknown> = Promise.resolve()

  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work)
    queue = next.catch(() => undefined)
    return next
  }

  const dailyOf = async (symbol: string): Promise<DailyCloses | null> => {
    const known = kept.get(symbol)
    const now = deps.now().getTime()
    if (known && now - known.at < CLOSES_KEEP_MS) return known.daily
    const daily = deps.closes ? await deps.closes(symbol).catch(() => null) : null
    kept.set(symbol, { at: now, daily })
    return daily
  }

  const indicatorHitsFor = async (current: AppState, prices: Record<string, number>, today: string): Promise<IndicatorHit[]> => {
    const found: IndicatorHit[] = []
    for (const [symbol, price] of Object.entries(prices)) {
      const alerts = current.indicatorAlerts[symbol] ?? []
      if (alerts.length === 0) continue
      const daily = await dailyOf(symbol)
      if (!daily || daily.closes.length === 0) continue
      const session = sessionDayOf(daily.lastDay, daily.timezone, deps.now().getTime(), daily.everyDay ?? false)
      const live = withLivePrice(daily.closes, daily.lastDay, price, session)
      found.push(...indicators.check(symbol, alerts, live, current.indicators.sma, today))
    }
    return found
  }

  const record = async (result: Outcome): Promise<Recorded> => {
    // What gets announced should no attempt be saved: the alerts standing in the last state read.
    let due = result.events
    for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
      try {
        const fresh = await deps.read()
        const standing = standingIn(fresh, result)
        due = standing.events
        const next = afterOutcome(fresh, standing)
        const outcome = await deps.save(next, fresh.rev)
        if (outcome.ok) return { state: { ...next, rev: outcome.rev }, events: due }
      } catch (error) {
        // Trying again at once changes nothing about a file that cannot be read.
        if (isUnreadableState(error)) return { state: null, events: due, unwritable: true }
      }
    }
    return { state: null, events: due }
  }

  // What was last heard of a symbol no longer watched must not judge an alert set on it later.
  const forget = (symbols: string[]): void => {
    watcher.forget(symbols)
    indicators.forget(symbols)
    symbols.forEach((symbol) => priced.delete(symbol))
  }

  // `isNew` says whether Yahoo is telling these prices now, or only saying them again.
  const run = (prices: Record<string, number>, isNew: boolean): Promise<AlertEvent[]> =>
    enqueue(async () => {
      if (!state || Object.keys(prices).length === 0) return []
      const watching = watchedSymbols(state)
      // A tick said again on joining is older than whatever was heard since the symbol began to be watched.
      const judged = Object.fromEntries(
        Object.entries(prices).filter(([symbol]) => watching.includes(symbol) && (isNew || !priced.has(symbol))),
      )
      const held = guard.held(Object.keys(judged), isNew)
      const moment = deps.now()
      const today = dayOf(moment)
      const before = state
      const hits = watcher.check(before.lines, judged, today).filter((hit) => !held.has(hit.drawingId))
      const indicatorHits = (await indicatorHitsFor(before, judged, today)).filter(
        (hit) => !held.has(hit.alertId) && stillArmed(state, hit),
      )
      Object.keys(judged).forEach((symbol) => priced.add(symbol))
      // A save while the closes were loading may have left some unwatched, before their readings were noted.
      const watchedNow = watchedSymbols(state)
      forget(Object.keys(judged).filter((symbol) => !watchedNow.includes(symbol)))
      if (hits.length === 0 && indicatorHits.length === 0 && !hasExpired(before, today)) return []
      const chat = hits.length + indicatorHits.length > 0 ? await deps.chat?.().catch(() => null) : null
      const marked = chat ? { telegram: chat } : {}
      const lineEvents = hits.map((hit) => ({
        id: deps.newId(),
        symbol: hit.symbol,
        level: hit.level,
        price: hit.price,
        direction: hit.direction,
        at: moment.toISOString(),
        text: textOf(before, hit),
        ...marked,
      }))
      const indicatorEvents = indicatorHits.map((hit) => {
        const alert = before.indicatorAlerts[hit.symbol]?.find((candidate) => candidate.id === hit.alertId)
        return {
          id: deps.newId(),
          symbol: hit.symbol,
          level: hit.level,
          price: hit.price,
          direction: hit.direction,
          at: moment.toISOString(),
          text: null,
          label: alert ? indicatorLabel(alert, before.indicators.sma) : 'Indicator alert',
          ...marked,
        }
      })
      const events = [...lineEvents, ...indicatorEvents]
      const outcome = { hits, indicatorHits, events, today }
      const { state: saved, events: due, unwritable } = await record(outcome)
      if (saved) stateSaved(saved)
      else if (unwritable && state) {
        // Kept in memory, so that it is told once and not at each crossing. The file still says otherwise, and has the
        // last word once it can be read.
        known = false
        watch(afterOutcome(state, standingIn(state, outcome)))
      }
      if (due.length === 0) return []
      deps.announce(due)
      return due
    })

  const check = (prices: Record<string, number>): Promise<AlertEvent[]> => run(prices, true)

  const checkQuotes = (quotes: Quote[]): Promise<AlertEvent[]> => {
    const now = deps.now().getTime()
    quotes
      .filter((quote) => quote.source !== undefined)
      .forEach(({ symbol, time }) => {
        guard.backedUp(symbol)
        // No later than now: a wrong time of the backup must not silence the live channel.
        const upTo = Math.max(outdatedAt.get(symbol) ?? 0, tickedAt.get(symbol) ?? 0, Math.min(time ?? 0, now))
        outdatedAt.set(symbol, upTo)
      })
    const yahoo = quotes.filter((quote) => quote.source === undefined)
    return check(Object.fromEntries(yahoo.map((quote) => [quote.symbol, latestPrice(quote)])))
  }

  const onTicks = (ticks: LiveTick[]): void => {
    const current = ticks.filter((tick) => tick.time > (outdatedAt.get(tick.symbol) ?? Number.NEGATIVE_INFINITY))
    ticks.forEach((tick) => tickedAt.set(tick.symbol, tick.time))
    // What comes on joining is the last tick the channel had, said again.
    run(Object.fromEntries(current.map((tick) => [tick.symbol, tick.price])), !joining).catch(() => undefined)
  }

  const subscribe = (): void => {
    const symbols = state ? watchedSymbols(state).sort() : []
    const key = symbols.join(',')
    if (key === watched) return
    watched = key
    leave?.()
    joining = true
    leave = symbols.length > 0 ? deps.join(symbols, onTicks) : null
    joining = false
  }

  const watch = (next: AppState): void => {
    const before = state ? watchedSymbols(state) : []
    const after = watchedSymbols(next)
    guard.startedWatching(after.filter((symbol) => !before.includes(symbol)))
    forget(before.filter((symbol) => !after.includes(symbol)))
    guard.saved(state, next)
    state = next
    subscribe()
  }

  const stateSaved = (next: AppState): void => {
    known = true
    told += 1
    watch(next)
  }

  // A save that comes while the file is read tells newer settings than the ones read.
  const load = async (): Promise<void> => {
    const before = told
    try {
      const read = await deps.read()
      if (told === before) stateSaved(read)
    } catch (error) {
      if (!isUnreadableState(error)) throw error
      // The alerts in what can be read of the file go on being watched until it is read in full.
      if (error.readable && !state) watch(error.readable)
    }
  }

  const poll = (): void => {
    if (!known) load().catch(() => undefined)
    const symbols = state ? watchedSymbols(state) : []
    if (symbols.length === 0) return
    enqueue(() => deps.quotes(symbols))
      .then(checkQuotes)
      .catch(() => undefined)
  }

  const start = async (): Promise<void> => {
    stopPolling = deps.every(poll, POLL_MS)
    await load()
  }

  const stop = (): void => {
    leave?.()
    leave = null
    stopPolling?.()
    stopPolling = null
  }

  const settled = async (): Promise<void> => {
    let current = queue
    await current
    while (current !== queue) {
      current = queue
      await current
    }
  }

  return { start, stateSaved, check, settled, stop }
}
