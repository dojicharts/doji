import { expect, test } from 'vitest'
import { type AlertEvent, type AppState, DEFAULT_STATE, type Drawing, type IndicatorAlert } from '../shared/types'
import type { DailyCloses } from './alertMonitor'
import type { FiredElsewhere } from './alertPlan'
import { createAlertRelay, recordFired } from './alertRelay'
import { createMemoryAlertWatch } from './memoryPorts'
import { type SaveOutcome, unreadableState } from './stateStore'

const level = (id: string, value: number, over: Record<string, unknown> = {}): Drawing =>
  ({ id, kind: 'hline', pane: 'price', timeframe: 'D', value, color: '#FFFFFF', width: 1, pricedAt: '2020-01-01', alert: true, ...over }) as Drawing

const stateWith = (lines: Record<string, Drawing[]>, indicatorAlerts: Record<string, IndicatorAlert[]> = {}, rev = 5): AppState => ({
  ...DEFAULT_STATE,
  rev,
  lines,
  indicatorAlerts,
})

const eventOf = (id: string, symbol = 'AAPL'): AlertEvent => ({
  id,
  symbol,
  level: 10,
  price: 11,
  direction: 'up',
  at: '2026-12-03T12:00:00.000Z',
  text: null,
})

const firedLine = (id: string, drawingId: string, day = '2026-12-03', symbol = 'AAPL'): FiredElsewhere => ({ event: eventOf(id, symbol), drawingId, day })

const firedIndicator = (id: string, alertId: string, day = '2026-12-03', symbol = 'AAPL'): FiredElsewhere => ({ event: eventOf(id, symbol), alertId, day })

const harness = (
  initial: AppState,
  over: { conflicts?: number; chat?: string | null; closes?: (symbol: string) => Promise<DailyCloses | null>; start?: Date } = {},
) => {
  const { watch, box: remote, fire } = createMemoryAlertWatch()
  const box = {
    state: initial,
    saves: 0,
    conflicts: over.conflicts ?? 0,
    announced: [] as AlertEvent[],
    broken: null as Error | null,
    tick: null as (() => void) | null,
    stopped: false,
    now: over.start ?? new Date(2026, 11, 3, 12, 0, 0),
  }
  const relay = createAlertRelay({
    watch,
    read: async () => {
      if (box.broken) throw box.broken
      return box.state
    },
    save: async (state, baseRev): Promise<SaveOutcome> => {
      box.saves += 1
      if (box.conflicts > 0) {
        box.conflicts -= 1
        return { ok: false, reason: 'conflict' }
      }
      if (baseRev !== box.state.rev) return { ok: false, reason: 'conflict' }
      box.state = { ...state, rev: box.state.rev + 1 }
      return { ok: true, rev: box.state.rev }
    },
    closes: over.closes ?? (async () => ({ closes: [1, 2, 3], lastDay: '2026-12-02' })),
    chat: async () => over.chat ?? null,
    announce: (alerts) => {
      box.announced.push(...alerts)
    },
    now: () => box.now,
    every: (run) => {
      box.tick = run
      return () => {
        box.stopped = true
      }
    },
  })
  const wait = async (): Promise<void> => {
    await relay.settled()
  }
  const advance = async (ms: number): Promise<void> => {
    box.now = new Date(box.now.getTime() + ms)
    box.tick?.()
    await wait()
  }
  return { relay, box, remote, fire, wait, advance }
}

const armedRsi: Record<string, IndicatorAlert[]> = { AAPL: [{ id: 'r', kind: 'rsi', value: 70, armed: true }] }

test('Should send the plan on start, and again after a save only when it changed', async () => {
  const { relay, remote, wait } = harness(stateWith({ AAPL: [level('a', 10)] }), { chat: '42' })
  await relay.start()
  expect(remote.plans).toHaveLength(1)
  expect(remote.plans[0].chat).toBe('42')
  expect(remote.plans[0].lines.map((line) => line.id)).toEqual(['a'])
  relay.stateSaved(stateWith({ AAPL: [level('a', 10)] }, {}, 6))
  await wait()
  expect(remote.plans).toHaveLength(1)
  relay.stateSaved(stateWith({ AAPL: [level('a', 10), level('b', 12)] }, {}, 7))
  await wait()
  expect(remote.plans).toHaveLength(2)
  expect(remote.plans[1].lines.map((line) => line.id)).toEqual(['a', 'b'])
})

test('Should send the plan again when the linked chat changes, within a minute', async () => {
  let chat: string | null = null
  const { watch, box: remote } = createMemoryAlertWatch()
  let tick: (() => void) | null = null
  const relay = createAlertRelay({
    watch,
    read: async () => stateWith({ AAPL: [level('a', 10)] }),
    save: async () => ({ ok: true, rev: 6 }),
    closes: async () => null,
    chat: async () => chat,
    announce: () => undefined,
    now: () => new Date(2026, 11, 3, 12),
    every: (run) => {
      tick = run
      return () => undefined
    },
  })
  await relay.start()
  chat = '7'
  ;(tick as unknown as () => void)()
  await relay.settled()
  expect(remote.plans.map((plan) => plan.chat)).toEqual([null, '7'])
})

test('Should send the closes of the symbols with an indicator alert, and again after ten minutes', async () => {
  const asked: string[] = []
  const { relay, remote, advance } = harness(stateWith({}, armedRsi), {
    closes: async (symbol) => {
      asked.push(symbol)
      return { closes: [1, 2, 3], lastDay: '2026-12-02', timezone: 'America/New_York' }
    },
  })
  await relay.start()
  expect(remote.closes).toEqual([{ symbol: 'AAPL', daily: { closes: [1, 2, 3], lastDay: '2026-12-02', timezone: 'America/New_York' } }])
  await advance(9 * 60_000)
  expect(asked).toEqual(['AAPL'])
  await advance(2 * 60_000)
  expect(asked).toEqual(['AAPL', 'AAPL'])
  expect(remote.closes).toHaveLength(2)
})

test('Should send no closes for a symbol without indicator alerts, and tell none when they cannot be had', async () => {
  const { relay, remote } = harness(stateWith({ AAPL: [level('a', 10)] }))
  await relay.start()
  expect(remote.closes).toEqual([])
  const failing = harness(stateWith({}, armedRsi), {
    closes: async () => {
      throw new Error('no history')
    },
  })
  await failing.relay.start()
  expect(failing.remote.closes).toEqual([{ symbol: 'AAPL', daily: null }])
})

test('Should record what is pending on start and tell the page what it recorded', async () => {
  const { relay, box, remote, fire, wait } = harness(stateWith({ AAPL: [level('a', 10)] }))
  fire([firedLine('e1', 'a')])
  await relay.start()
  await wait()
  expect(box.state.alertHistory.map((event) => event.id)).toEqual(['e1'])
  expect(box.state.lines.AAPL[0]).not.toHaveProperty('alert')
  expect(box.announced.map((event) => event.id)).toEqual(['e1'])
  expect(remote.recorded.map((item) => item.ids)).toEqual([['e1']])
  expect(remote.waiting).toEqual([])
})

test('Should disarm a line that fired once, and mark the day of one that repeats', async () => {
  const { relay, box, fire, wait } = harness(stateWith({ AAPL: [level('once', 10), level('every', 12, { alertRepeat: true })] }))
  await relay.start()
  fire([firedLine('e1', 'once'), firedLine('e2', 'every', '2026-12-03')])
  await wait()
  const [once, every] = box.state.lines.AAPL
  expect(once).not.toHaveProperty('alert')
  expect(every).toMatchObject({ alert: true, alertRepeat: true, alertFiredOn: '2026-12-03' })
  expect(box.state.alertHistory.map((event) => event.id)).toEqual(['e2', 'e1'])
})

test('Should disarm an indicator alert that fired', async () => {
  const { relay, box, fire, wait } = harness(stateWith({}, armedRsi))
  await relay.start()
  fire([firedIndicator('e1', 'r')])
  await wait()
  expect(box.state.indicatorAlerts.AAPL[0]).toMatchObject({ id: 'r', armed: false })
})

test('Should not record twice an alert delivered twice, nor announce it twice', async () => {
  const { relay, box, remote, fire, wait } = harness(stateWith({ AAPL: [level('a', 10, { alertRepeat: true })] }))
  await relay.start()
  fire([firedLine('e1', 'a')])
  await wait()
  const saves = box.saves
  fire([firedLine('e1', 'a')])
  await wait()
  expect(box.saves).toBe(saves)
  expect(box.state.alertHistory).toHaveLength(1)
  expect(box.announced).toHaveLength(1)
  expect(remote.recorded.map((item) => item.ids)).toEqual([['e1'], ['e1']])
})

test('Should not arm again a line that the user armed again after it fired', async () => {
  const { relay, box, fire, wait } = harness(stateWith({ AAPL: [level('a', 10)] }))
  await relay.start()
  fire([firedLine('e1', 'a')])
  await wait()
  box.state = { ...stateWith({ AAPL: [level('a', 10)] }, {}, box.state.rev + 1), alertHistory: box.state.alertHistory }
  fire([firedLine('e1', 'a')])
  await wait()
  expect(box.state.lines.AAPL[0]).toHaveProperty('alert', true)
})

test('Should acknowledge with the plan of the settings it saved', async () => {
  const { relay, remote, fire, wait } = harness(stateWith({ AAPL: [level('once', 10), level('other', 20)] }))
  await relay.start()
  fire([firedLine('e1', 'once')])
  await wait()
  const [{ plan }] = remote.recorded
  expect(plan.lines.map((line) => line.id)).toEqual(['other'])
  expect(remote.plans).toHaveLength(1)
})

test('Should read again and try again when a save is refused for a conflict', async () => {
  const { relay, box, fire, wait } = harness(stateWith({ AAPL: [level('a', 10)] }), { conflicts: 2 })
  await relay.start()
  fire([firedLine('e1', 'a')])
  await wait()
  expect(box.saves).toBe(3)
  expect(box.state.alertHistory.map((event) => event.id)).toEqual(['e1'])
})

test('Should announce what it could not save, and keep it pending until it can', async () => {
  const { relay, box, remote, fire, wait, advance } = harness(stateWith({ AAPL: [level('a', 10)] }), { conflicts: 3 })
  await relay.start()
  fire([firedLine('e1', 'a')])
  await wait()
  expect(box.announced.map((event) => event.id)).toEqual(['e1'])
  expect(remote.recorded).toEqual([])
  expect(remote.waiting).toHaveLength(1)
  await advance(60_000)
  expect(box.state.alertHistory.map((event) => event.id)).toEqual(['e1'])
  expect(remote.recorded.map((item) => item.ids)).toEqual([['e1']])
  expect(box.announced).toHaveLength(1)
})

test('Should announce but not acknowledge while the settings cannot be read, and record them when they can', async () => {
  const { relay, box, remote, fire, wait, advance } = harness(stateWith({ AAPL: [level('a', 10)] }))
  await relay.start()
  box.broken = unreadableState({ id: 'x', kind: 'json', parts: [] }, null)
  fire([firedLine('e1', 'a')])
  await wait()
  expect(box.announced.map((event) => event.id)).toEqual(['e1'])
  expect(remote.recorded).toEqual([])
  box.broken = null
  await advance(60_000)
  expect(box.state.alertHistory.map((event) => event.id)).toEqual(['e1'])
  expect(remote.recorded.map((item) => item.ids)).toEqual([['e1']])
  expect(box.announced).toHaveLength(1)
})

test('Should watch the alerts that can be read of settings that cannot be read in full', async () => {
  const { watch, box: remote } = createMemoryAlertWatch()
  const relay = createAlertRelay({
    watch,
    read: async () => {
      throw unreadableState({ id: 'x', kind: 'parts', parts: ['theme'] }, stateWith({ AAPL: [level('a', 10)] }))
    },
    save: async () => ({ ok: true, rev: 6 }),
    closes: async () => null,
    announce: () => undefined,
    now: () => new Date(2026, 11, 3, 12),
    every: () => () => undefined,
  })
  await relay.start()
  expect(remote.plans.map((plan) => plan.lines.map((line) => line.id))).toEqual([['a']])
})

test('Should take the alerts that ended off the lines on the first tick of a new day', async () => {
  const { relay, box, advance } = harness(stateWith({ AAPL: [level('a', 10, { alertUntil: '2026-12-03' }), level('b', 11)] }))
  await relay.start()
  expect(box.saves).toBe(0)
  await advance(24 * 3_600_000)
  expect(box.state.lines.AAPL[0]).not.toHaveProperty('alert')
  expect(box.state.lines.AAPL[1]).toHaveProperty('alert', true)
  expect(box.saves).toBe(1)
  await advance(60_000)
  expect(box.saves).toBe(1)
})

test('Should give no prices to judge and tell nothing of its own', async () => {
  const { relay, box } = harness(stateWith({ AAPL: [level('a', 10)] }))
  await relay.start()
  expect(await relay.check({ AAPL: 11 })).toEqual([])
  expect(box.announced).toEqual([])
})

test('Should stop listening and ticking when stopped', async () => {
  const { relay, box, remote } = harness(stateWith({}))
  await relay.start()
  expect(remote.listeners.size).toBe(1)
  relay.stop()
  expect(remote.listeners.size).toBe(0)
  expect(box.stopped).toBe(true)
})

test('Should change nothing in settings that have nothing fired and nothing ended', () => {
  const state = stateWith({ AAPL: [level('a', 10)] })
  expect(recordFired(state, [], '2026-12-03')).toBeNull()
  expect(recordFired({ ...state, alertHistory: [eventOf('e1')] }, [firedLine('e1', 'a')], '2026-12-03')).toBeNull()
})

test('Should mark the latest day of a line that repeats and fired on two days while the page slept', async () => {
  const { relay, box, remote, fire, wait } = harness(stateWith({ AAPL: [level('every', 12, { alertRepeat: true })] }))
  await relay.start()
  fire([firedLine('e1', 'every', '2026-12-02'), firedLine('e2', 'every', '2026-12-03')])
  await wait()
  expect(box.state.lines.AAPL[0]).toMatchObject({ alertRepeat: true, alertFiredOn: '2026-12-03' })
  expect(remote.recorded.at(-1)?.ids).toEqual(['e1', 'e2'])
  expect(recordFired(stateWith({ AAPL: [level('every', 12, { alertRepeat: true })] }), [firedLine('e3', 'every', '2026-12-03'), firedLine('e4', 'every', '2026-12-02')], '2026-12-03')?.lines.AAPL[0]).toMatchObject({
    alertFiredOn: '2026-12-03',
  })
})

test('Should record what Rust fired when the page missed the event, on the next tick', async () => {
  const { relay, box, remote, advance } = harness(stateWith({ AAPL: [level('a', 10)] }))
  await relay.start()
  remote.waiting = [firedLine('e1', 'a')]
  expect(box.state.alertHistory).toHaveLength(0)
  await advance(60_000)
  expect(box.state.alertHistory.map((event) => event.id)).toEqual(['e1'])
  expect(box.state.lines.AAPL[0]).not.toHaveProperty('alert')
  expect(box.announced.map((event) => event.id)).toEqual(['e1'])
  expect(remote.recorded.at(-1)?.ids).toEqual(['e1'])
  expect(remote.waiting).toEqual([])
})
