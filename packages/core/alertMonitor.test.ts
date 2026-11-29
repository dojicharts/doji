import { expect, test } from 'vitest'
import { type AlertEvent, type AppState, DEFAULT_STATE, type Drawing, type LiveTick, type Quote } from '../../shared/types'
import { type DailyCloses, createAlertMonitor, followSaves } from './alertMonitor'
import type { SaveOutcome } from './stateStore'

const level = (id: string, value: number, over: Partial<Drawing> = {}): Drawing =>
  ({ id, kind: 'hline', pane: 'price', timeframe: 'D', value, color: '#FFFFFF', width: 1, pricedAt: '2020-01-01', alert: true, ...over }) as Drawing

const stateWith = (lines: Record<string, Drawing[]>, rev = 5): AppState => ({ ...DEFAULT_STATE, rev, lines })

const tick = (symbol: string, price: number): LiveTick => ({ symbol, price, change: 0, changePercent: 0, time: 1, session: 'regular', volume: null })

const harness = (
  initial: AppState,
  over: {
    conflicts?: number
    quotes?: Quote[]
    closes?: number[]
    failures?: number
    daily?: () => Promise<DailyCloses | null>
    // What the state becomes while the first save is under way, as when a newer copy of it replaces this one.
    replacedBy?: AppState
  } = {},
) => {
  const box = {
    state: initial,
    saves: 0,
    conflicts: over.conflicts ?? 0,
    failures: over.failures ?? 0,
    joined: [] as string[][],
    left: 0,
    send: null as ((ticks: LiveTick[]) => void) | null,
    announced: [] as AlertEvent[],
    poll: null as (() => void) | null,
    quotesAsked: [] as string[][],
  }
  let counter = 0
  const monitor = createAlertMonitor({
    read: async () => box.state,
    save: async (state, baseRev): Promise<SaveOutcome> => {
      box.saves += 1
      if (over.replacedBy && box.saves === 1) {
        box.state = over.replacedBy
        return { ok: false, reason: 'conflict' }
      }
      if (box.failures > 0) {
        box.failures -= 1
        throw new Error('disk full')
      }
      if (box.conflicts > 0) {
        box.conflicts -= 1
        box.state = { ...box.state, rev: box.state.rev + 1 }
        return { ok: false, reason: 'conflict' }
      }
      if (baseRev !== box.state.rev) return { ok: false, reason: 'conflict' }
      box.state = { ...state, rev: baseRev + 1 }
      return { ok: true, rev: baseRev + 1 }
    },
    join: (symbols, send) => {
      box.joined.push(symbols)
      box.send = send
      return () => {
        box.left += 1
      }
    },
    quotes: async (symbols) => {
      box.quotesAsked.push(symbols)
      return over.quotes ?? []
    },
    closes: over.daily ?? (async () => ({ closes: over.closes ?? [100, 100], lastDay: '2026-11-23' })),
    announce: (alerts) => {
      box.announced.push(...alerts)
    },
    now: () => new Date('2026-11-24T15:00:00Z'),
    every: (run) => {
      box.poll = run
      return () => undefined
    },
    newId: () => {
      counter += 1
      return `a${counter}`
    },
  })
  return { box, monitor }
}

test('Should listen to the live prices of the symbols with an armed drawing only', async () => {
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100)], PEP: [level('p', 50, { alert: false })] }))
  await monitor.start()
  expect(box.joined).toEqual([['KO']])
})

test('Should fire when a live price crosses an armed line, disarm it in the saved state and announce it with its text', async () => {
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100, { text: 'R1' } as Partial<Drawing>)] }))
  await monitor.start()
  box.send?.([tick('KO', 99)])
  await monitor.settled()
  box.send?.([tick('KO', 101)])
  await monitor.settled()
  expect(box.announced).toEqual([
    { id: 'a1', symbol: 'KO', level: 100, price: 101, direction: 'up', at: '2026-11-24T15:00:00.000Z', text: 'R1' },
  ])
  expect(box.state.lines.KO[0]).not.toHaveProperty('alert')
  expect(box.state.rev).toBe(6)
  box.send?.([tick('KO', 99)])
  box.send?.([tick('KO', 102)])
  await monitor.settled()
  expect(box.announced).toHaveLength(1)
  expect(box.left).toBe(1)
})

test('Should also check the armed symbols every so often with their latest quote, outside regular hours too', async () => {
  const quotes: Quote[] = [{ symbol: 'KO', price: 99, change: 0, changePercent: 0, extended: null }]
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100)] }), { quotes })
  await monitor.start()
  box.poll?.()
  await monitor.settled()
  quotes[0] = { ...quotes[0], extended: { session: 'post', price: 100.5, changePercent: 1.5 } }
  box.poll?.()
  await monitor.settled()
  expect(box.quotesAsked).toEqual([['KO'], ['KO']])
  expect(box.announced.map((alert) => [alert.price, alert.direction])).toEqual([[100.5, 'up']])
})

test('Should disarm on top of a change saved meanwhile', async () => {
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100)] }), { conflicts: 1 })
  await monitor.start()
  box.send?.([tick('KO', 99)])
  box.send?.([tick('KO', 101)])
  await monitor.settled()
  expect(box.saves).toBe(2)
  expect(box.state.lines.KO[0]).not.toHaveProperty('alert')
})

test('Should follow the symbols armed after a save of the state', async () => {
  const { box, monitor } = harness(stateWith({}))
  await monitor.start()
  expect(box.joined).toEqual([])
  monitor.stateSaved(stateWith({ AAPL: [level('a', 300)] }, 6))
  expect(box.joined).toEqual([['AAPL']])
  monitor.stateSaved(stateWith({ AAPL: [level('a', 300)] }, 7))
  expect(box.joined).toHaveLength(1)
})

test('Should still announce an alert when saving its disarm keeps failing', async () => {
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100)] }), { failures: 10 })
  await monitor.start()
  box.send?.([tick('KO', 99)])
  await monitor.settled()
  box.send?.([tick('KO', 101)])
  await monitor.settled()
  expect(box.announced.map((alert) => alert.level)).toEqual([100])
  expect(box.state.lines.KO[0]).toHaveProperty('alert', true)
})

test('Should disarm after a failed save once a later attempt works', async () => {
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100)] }), { failures: 1 })
  await monitor.start()
  box.send?.([tick('KO', 99)])
  await monitor.settled()
  box.send?.([tick('KO', 101)])
  await monitor.settled()
  expect(box.state.lines.KO[0]).not.toHaveProperty('alert')
})

test('Should leave armed a line moved to another level while its old level fired', async () => {
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100)] }))
  await monitor.start()
  box.send?.([tick('KO', 99)])
  await monitor.settled()
  box.state = stateWith({ KO: [level('k', 120)] }, 6)
  box.send?.([tick('KO', 101)])
  await monitor.settled()
  expect(box.announced.map((alert) => alert.level)).toEqual([100])
  expect(box.state.lines.KO[0]).toMatchObject({ value: 120, alert: true })
})

const moveAlert = { id: 'm', kind: 'move' as const, value: 3, armed: true }

test.each([
  ['removed', {}],
  ['disarmed', { KO: [level('k', 100, { alert: false })] }],
  ['past its last day', { KO: [level('k', 100, { alertUntil: '2026-11-23' } as Partial<Drawing>)] }],
])('Should say nothing of an alert that the state which replaced this one has %s', async (_name, lines) => {
  const replacedBy = stateWith({ ...lines, PEP: [level('p', 50)] }, 9)
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100)], PEP: [level('p', 50)] }), { replacedBy })
  await monitor.start()
  box.send?.([tick('KO', 99), tick('PEP', 49)])
  await monitor.settled()
  box.send?.([tick('KO', 101), tick('PEP', 51)])
  await monitor.settled()
  expect(box.announced.map((alert) => alert.symbol)).toEqual(['PEP'])
  expect(box.state.alertHistory.map((event) => event.symbol)).toEqual(['PEP'])
  expect(box.state.lines.PEP[0]).not.toHaveProperty('alert')
})

const TODAY = (() => {
  const moment = new Date('2026-11-24T15:00:00Z')
  return `${moment.getFullYear()}-${String(moment.getMonth() + 1).padStart(2, '0')}-${String(moment.getDate()).padStart(2, '0')}`
})()

test.each([
  ['already fired today', TODAY, []],
  ['last fired another day', '2026-11-23', ['KO']],
])('Should say a repeating alert once a day when the state which replaced this one has it %s', async (_name, alertFiredOn, said) => {
  const repeating = (over: object = {}) => ({ KO: [level('k', 100, { alertRepeat: true, ...over } as Partial<Drawing>)] })
  const { box, monitor } = harness(stateWith(repeating()), { replacedBy: stateWith(repeating({ alertFiredOn }), 9) })
  await monitor.start()
  box.send?.([tick('KO', 99)])
  await monitor.settled()
  box.send?.([tick('KO', 101)])
  await monitor.settled()
  expect(box.announced.map((alert) => alert.symbol)).toEqual(said)
  expect(box.state.alertHistory.map((event) => event.symbol)).toEqual(said)
})

test('Should keep quiet about an alert already gone even when saving then fails', async () => {
  const replacedBy = stateWith({ PEP: [level('p', 50)] }, 9)
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100)], PEP: [level('p', 50)] }), { replacedBy, failures: 10 })
  await monitor.start()
  box.send?.([tick('KO', 99), tick('PEP', 49)])
  await monitor.settled()
  box.send?.([tick('KO', 101), tick('PEP', 51)])
  await monitor.settled()
  expect(box.saves).toBe(3)
  expect(box.announced.map((alert) => alert.symbol)).toEqual(['PEP'])
})

test('Should say nothing of an indicator alert that the state which replaced this one no longer has', async () => {
  const replacedBy = { ...stateWith({}, 9), indicatorAlerts: { KO: [] } }
  const { box, monitor } = harness({ ...stateWith({}), indicatorAlerts: { KO: [moveAlert] } }, { closes: [100, 100], replacedBy })
  await monitor.start()
  box.send?.([tick('KO', 104)])
  await monitor.settled()
  expect(box.announced).toEqual([])
  expect(box.state.alertHistory).toEqual([])
})

test('Should listen to the symbols with an armed indicator alert too', async () => {
  const { box, monitor } = harness({ ...stateWith({}), indicatorAlerts: { KO: [moveAlert], PEP: [{ ...moveAlert, armed: false }] } })
  await monitor.start()
  expect(box.joined).toEqual([['KO']])
})

test('Should fire an indicator alert when the day moves past its percent, disarm it and say what it watched', async () => {
  const { box, monitor } = harness({ ...stateWith({}), indicatorAlerts: { KO: [moveAlert] } })
  await monitor.start()
  box.send?.([tick('KO', 100.5)])
  await monitor.settled()
  expect(box.announced).toEqual([])
  box.send?.([tick('KO', 104)])
  await monitor.settled()
  expect(box.announced).toEqual([
    {
      id: 'a1',
      symbol: 'KO',
      level: 3,
      price: 104,
      direction: 'up',
      at: '2026-11-24T15:00:00.000Z',
      text: null,
      label: 'Day move beyond 3%',
    },
  ])
  expect(box.state.indicatorAlerts.KO).toEqual([{ ...moveAlert, armed: false }])
})

test('Should start a new daily bar with the live price when the exchange is already in a new session day', async () => {
  const daily = async (): Promise<DailyCloses> => ({ closes: [100, 102], lastDay: '2026-11-23', timezone: 'America/New_York', everyDay: false })
  const { box, monitor } = harness({ ...stateWith({}), indicatorAlerts: { KO: [moveAlert] } }, { daily })
  await monitor.start()
  box.send?.([tick('KO', 104.5)])
  await monitor.settled()
  expect(box.announced).toEqual([])
  box.send?.([tick('KO', 105.5)])
  await monitor.settled()
  expect(box.announced.map((alert) => alert.price)).toEqual([105.5])
})

test('Should not announce an indicator alert removed while its daily closes were loading', async () => {
  const loaded: { finish: () => void } = { finish: () => undefined }
  const daily = (): Promise<DailyCloses> =>
    new Promise((resolve) => {
      loaded.finish = () => resolve({ closes: [100, 100], lastDay: '2026-11-23' })
    })
  const { box, monitor } = harness({ ...stateWith({}), indicatorAlerts: { KO: [moveAlert] } }, { daily })
  await monitor.start()
  box.send?.([tick('KO', 104)])
  await Promise.resolve()
  monitor.stateSaved({ ...stateWith({}, 6), indicatorAlerts: { KO: [] } })
  loaded.finish()
  await monitor.settled()
  expect(box.announced).toEqual([])
})

test('Should keep each alert that fires in the saved history, newest first', async () => {
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100)], PEP: [level('p', 50)] }))
  await monitor.start()
  box.send?.([tick('KO', 99), tick('PEP', 49)])
  await monitor.settled()
  box.send?.([tick('KO', 101)])
  await monitor.settled()
  box.send?.([tick('PEP', 51)])
  await monitor.settled()
  expect(box.state.alertHistory.map((event) => `${event.symbol} ${event.level}`)).toEqual(['PEP 50', 'KO 100'])
})

test('Should keep a repeating alert armed, remember the day it fired and not fire it again that day', async () => {
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100, { alertRepeat: true } as Partial<Drawing>)] }))
  await monitor.start()
  box.send?.([tick('KO', 99)])
  await monitor.settled()
  box.send?.([tick('KO', 101)])
  await monitor.settled()
  const moment = new Date('2026-11-24T15:00:00Z')
  const localDay = `${moment.getFullYear()}-${String(moment.getMonth() + 1).padStart(2, '0')}-${String(moment.getDate()).padStart(2, '0')}`
  expect(box.state.lines.KO[0]).toMatchObject({ alert: true, alertRepeat: true, alertFiredOn: localDay })
  box.send?.([tick('KO', 99)])
  await monitor.settled()
  box.send?.([tick('KO', 101)])
  await monitor.settled()
  expect(box.announced).toHaveLength(1)
})

test('Should disarm an alert past its last day without firing it', async () => {
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100, { alertUntil: '2026-11-23' } as Partial<Drawing>), level('j', 200)] }))
  await monitor.start()
  box.send?.([tick('KO', 99)])
  await monitor.settled()
  expect(box.state.lines.KO[0]).not.toHaveProperty('alert')
  expect(box.state.lines.KO[0]).not.toHaveProperty('alertUntil')
  expect(box.state.lines.KO[1]).toHaveProperty('alert', true)
  expect(box.announced).toEqual([])
})

test('Should disarm a crypto trend alert that fired, reading its level on the seven day calendar', async () => {
  const trend = { id: 't', pane: 'price', timeframe: 'D', color: '#FFFFFF', width: 1, pricedAt: '2020-01-01', alert: true, extendRight: true, p1: { date: '2026-11-20', value: 100 }, p2: { date: '2026-11-23', value: 130 } } as Drawing
  const { box, monitor } = harness(stateWith({ 'BTC-USD': [trend] }))
  await monitor.start()
  box.send?.([tick('BTC-USD', 139)])
  await monitor.settled()
  box.send?.([tick('BTC-USD', 141)])
  await monitor.settled()
  expect(box.announced.map((alert) => alert.level)).toEqual([140])
  expect(box.state.lines['BTC-USD'][0]).not.toHaveProperty('alert')
})

test('Should follow the saves that were written, and no others', async () => {
  const followed: AppState[] = []
  const asked: unknown[] = []
  const outcomes: SaveOutcome[] = [{ ok: true, rev: 5 }, { ok: true, rev: 5, superseded: true }, { ok: false, reason: 'conflict' }]
  const save = followSaves(
    async (_state, baseRev, by) => {
      asked.push([baseRev, by])
      return outcomes[asked.length - 1]
    },
    (state) => followed.push(state),
  )
  const sent = [2, 1, 3].map((seq) => save({ ...DEFAULT_STATE, symbol: `S${seq}` }, 4, { page: 'tab', seq }))
  expect(await Promise.all(sent)).toEqual(outcomes)
  expect(asked).toEqual([2, 1, 3].map((seq) => [4, { page: 'tab', seq }]))
  expect(followed).toEqual([{ ...DEFAULT_STATE, symbol: 'S2', rev: 5 }])
})
