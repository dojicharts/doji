import { afterEach, expect, test, vi } from 'vitest'
import { type AlertEvent, type AppState, DEFAULT_STATE, type Drawing, type LiveTick, type Quote } from '../shared/types'
import { type DailyCloses, createAlertMonitor, followSaves } from './alertMonitor'
import { type SaveOutcome, unreadableState } from './stateStore'

afterEach(() => vi.unstubAllEnvs())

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
    clock?: () => Date
    // What the live channel says again to whoever joins it.
    replayed?: () => LiveTick[]
    // The mark of the Telegram chat this computer tells.
    chat?: () => Promise<string | null>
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
    // What reading or saving the state fails with, while it does.
    broken: null as Error | null,
    reads: 0,
    held: null as Promise<void> | null,
  }
  let counter = 0
  const monitor = createAlertMonitor({
    read: async () => {
      box.reads += 1
      const state = box.state
      await box.held
      if (box.broken) throw box.broken
      return state
    },
    save: async (state, baseRev): Promise<SaveOutcome> => {
      box.saves += 1
      if (box.broken) throw box.broken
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
      const again = over.replayed?.() ?? []
      if (again.length > 0) send(again)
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
    now: over.clock ?? (() => new Date('2026-11-24T15:00:00Z')),
    ...(over.chat ? { chat: over.chat } : {}),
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

test.each([
  ['linked', 'c0ffee00c0ff', { telegram: 'c0ffee00c0ff' }],
  ['not linked', null, {}],
])('Should mark each alert it records with the Telegram chat this computer tells, here %s', async (_name, mark, marked) => {
  const initial = { ...stateWith({ KO: [level('k', 100)] }), indicatorAlerts: { KO: [moveAlert] } }
  const { box, monitor } = harness(initial, { closes: [100, 100], chat: async () => mark })
  await monitor.start()
  box.send?.([tick('KO', 99)])
  box.send?.([tick('KO', 104)])
  await monitor.settled()
  expect(box.announced).toHaveLength(2)
  for (const event of [...box.announced, ...box.state.alertHistory]) {
    expect({ telegram: event.telegram }).toEqual({ telegram: undefined, ...marked })
    expect('telegram' in event).toBe(mark !== null)
  }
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

test.each([
  ['Pacific/Kiritimati', '2026-11-24T08:00:00+14:00'],
  ['Europe/Madrid', '2026-11-24T15:00:00+01:00'],
  ['Etc/GMT+12', '2026-11-24T15:00:00-12:00'],
])('Should disarm a crypto trend alert that fired, reading its level on the seven day calendar of the day in %s', async (zone, moment) => {
  vi.stubEnv('TZ', zone)
  const trend = { id: 't', pane: 'price', timeframe: 'D', color: '#FFFFFF', width: 1, pricedAt: '2020-01-01', alert: true, extendRight: true, p1: { date: '2026-11-20', value: 100 }, p2: { date: '2026-11-23', value: 130 } } as Drawing
  const { box, monitor } = harness(stateWith({ 'BTC-USD': [trend] }), { clock: () => new Date(moment) })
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

const yahooQuote = (price: number, over: Partial<Quote> = {}): Quote => ({ symbol: 'KO', price, change: 0, changePercent: 0, extended: null, ...over })

const backupQuote = (price: number, time: number, over: Partial<Quote> = {}): Quote => yahooQuote(price, { source: 'Finnhub', time, ...over })

const polling = async (initial: AppState, daily?: () => Promise<DailyCloses | null>) => {
  const quotes: Quote[] = []
  const clock = { ms: Date.parse('2026-11-24T15:00:00Z') }
  const channel: { replayed: LiveTick[] } = { replayed: [] }
  const { box, monitor } = harness(initial, {
    quotes,
    clock: () => new Date(clock.ms),
    replayed: () => channel.replayed,
    ...(daily ? { daily } : {}),
  })
  await monitor.start()
  const poll = async (quote: Quote) => {
    quotes.splice(0, quotes.length, quote)
    box.poll?.()
    await monitor.settled()
  }
  const ticked = async (price: number, time: number) => {
    box.send?.([{ ...tick('KO', price), time }])
    await monitor.settled()
  }
  const fired = () => box.announced.map((alert) => [alert.price, alert.direction])
  // The settings as the user saves them.
  const save = async (change: Partial<AppState>) => {
    box.state = { ...box.state, ...change, rev: box.state.rev + 1 }
    monitor.stateSaved(box.state)
    await monitor.settled()
  }
  const later = (ms: number) => {
    clock.ms += ms
  }
  const nextDay = () => later(86_400_000)
  return { box, monitor, poll, ticked, fired, save, later, nextDay, channel }
}

test('Should not fire when a backup takes over from a price outside regular hours it does not have', async () => {
  const { poll, fired, box } = await polling(stateWith({ KO: [level('k', 103)] }))
  await poll(yahooQuote(100, { extended: { session: 'post', price: 105, changePercent: 5 }, time: 1_000 }))
  await poll(backupQuote(100, 1_000))
  await poll(backupQuote(100, 2_000))
  expect(fired()).toEqual([])
  expect(box.state.lines.KO[0]).toHaveProperty('alert', true)
})

test('Should say once Yahoo is back that a line was crossed while the source changed', async () => {
  const { poll, fired } = await polling(stateWith({ KO: [level('k', 100)] }))
  await poll(yahooQuote(101, { time: 1_000 }))
  await poll(backupQuote(98, 2_000))
  expect(fired()).toEqual([])
  await poll(yahooQuote(99, { time: 3_000 }))
  expect(fired()).toEqual([[99, 'down']])
})

test('Should keep comparing the live prices of Yahoo with one another while its quotes come from a backup', async () => {
  const { poll, ticked, fired } = await polling(stateWith({ KO: [level('k', 100)] }))
  await ticked(101, 1_000)
  await poll(backupQuote(101.5, 2_000))
  await ticked(99, 3_000)
  expect(fired()).toEqual([[99, 'down']])
})

// A second line far from the price, which keeps the symbol watched whatever happens to the first.
const far = level('far', 50)

const koLines = (...drawings: Drawing[]) => ({ lines: { KO: drawings } })

test('Should not announce on the return of Yahoo a line set while a backup priced the symbol', async () => {
  const { poll, fired, save, box } = await polling(stateWith({ KO: [far] }))
  await poll(yahooQuote(101, { time: 1_000 }))
  await poll(backupQuote(98, 2_000))
  await save(koLines(far, level('k', 100)))
  await poll(backupQuote(98.2, 3_000))
  await poll(yahooQuote(98.3, { time: 4_000 }))
  expect(fired()).toEqual([])
  expect(box.state.lines.KO[1]).toHaveProperty('alert', true)
  await poll(yahooQuote(100.5, { time: 5_000 }))
  expect(fired()).toEqual([[100.5, 'up']])
})

test('Should not announce on the return of Yahoo a line set after its last price, before the backup gave one', async () => {
  const { poll, fired, save } = await polling(stateWith({ KO: [far] }))
  await poll(yahooQuote(101, { time: 1_000 }))
  await save(koLines(far, level('k', 100)))
  await poll(backupQuote(98, 2_000))
  await poll(yahooQuote(98.3, { time: 3_000 }))
  expect(fired()).toEqual([])
})

test('Should not announce on the return of Yahoo a line moved, or taken off and put back, while on the backup', async () => {
  const { poll, fired, save } = await polling(stateWith({ KO: [far, level('k', 90), level('r', 100)] }))
  await poll(yahooQuote(101, { time: 1_000 }))
  await poll(backupQuote(98.9, 2_000, { time: undefined }))
  await save(koLines(far, level('k', 99.5), level('r', 100, { alert: false })))
  await save(koLines(far, level('k', 99.5), level('r', 100)))
  await poll(yahooQuote(98.8, { time: 3_000 }))
  expect(fired()).toEqual([])
})

test('Should still announce on the return of Yahoo a line crossed meanwhile that was only repainted', async () => {
  const { poll, fired, save } = await polling(stateWith({ KO: [level('k', 100)] }))
  await poll(yahooQuote(101, { time: 1_000 }))
  await poll(backupQuote(98, 2_000))
  await save(koLines(level('k', 100, { color: '#000000', width: 3 })))
  await poll(yahooQuote(99, { time: 3_000 }))
  expect(fired()).toEqual([[99, 'down']])
})

test('Should not take for new a tick first heard on joining, even before the backup gave a price', async () => {
  const { poll, fired, save, channel } = await polling(stateWith({}))
  channel.replayed = [{ ...tick('KO', 101), time: 1_000 }]
  await save(koLines(level('k', 100)))
  await poll(backupQuote(98, 2_000))
  await poll(yahooQuote(98.3, { time: 3_000 }))
  expect(fired()).toEqual([])
})

test('Should not take a tick older than the prices of the backup for the return of Yahoo', async () => {
  const { poll, ticked, fired, save } = await polling(stateWith({ KO: [far] }))
  await ticked(101, 1_000)
  await poll(backupQuote(98, 5_000))
  await save(koLines(far, level('k', 100)))
  await poll(backupQuote(98, 0, { time: undefined }))
  await ticked(101, 4_000)
  await ticked(98.3, 4_500)
  expect(fired()).toEqual([])
})

test('Should hold a line set meanwhile only for the first new tick of Yahoo, and announce one that stayed at once', async () => {
  const { poll, ticked, fired, save } = await polling(stateWith({ KO: [level('stayed', 99)] }))
  await ticked(101, 1_000)
  await poll(backupQuote(100.5, 2_000))
  await save(koLines(level('stayed', 99), level('new', 100)))
  await ticked(98, 3_000)
  expect(fired()).toEqual([[98, 'down']])
  await ticked(101, 4_000)
  expect(fired()).toEqual([[98, 'down'], [101, 'up']])
})

test('Should announce on the return of Yahoo a day move armed while on the backup that it never announced', async () => {
  const { poll, fired, save } = await polling({ ...stateWith({ KO: [far] }), indicatorAlerts: {} })
  await poll(yahooQuote(100, { time: 1_000 }))
  await poll(backupQuote(106, 2_000, { change: 6 }))
  await save({ indicatorAlerts: { KO: [moveAlert] } })
  await poll(backupQuote(106.2, 3_000, { change: 6.2 }))
  expect(fired()).toEqual([])
  await poll(yahooQuote(106.3, { time: 4_000 }))
  expect(fired()).toEqual([[106.3, 'up']])
})

const averageAlert = { id: 'a', kind: 'average' as const, value: 0, averageId: 's', armed: true }

const watchingAverage = (length = 5): AppState => ({
  ...stateWith({ KO: [far] }),
  indicators: { ...DEFAULT_STATE.indicators, sma: [{ id: 's', length, color: '#FFFFFF', width: 1 }] },
  indicatorAlerts: { KO: [averageAlert] },
})

const flat = async (): Promise<DailyCloses> => ({ closes: [100, 100, 100, 100, 100, 100], lastDay: '2026-11-23' })

test('Should announce on the return of Yahoo an average crossed meanwhile by an alert that stayed set', async () => {
  const { poll, fired } = await polling(watchingAverage(), flat)
  await poll(yahooQuote(101, { time: 1_000 }))
  await poll(backupQuote(98, 2_000))
  await poll(yahooQuote(99, { time: 3_000 }))
  expect(fired()).toEqual([[99, 'down']])
})

test('Should hold an average alert armed anew even when the price of the backup could not be read against any closes', async () => {
  const closes: { read: boolean } = { read: true }
  const { poll, fired, save, later } = await polling(watchingAverage(), async () => (closes.read ? flat() : null))
  await poll(yahooQuote(101, { time: 1_000 }))
  closes.read = false
  later(11 * 60_000)
  await poll(backupQuote(98, 2_000))
  await save({ indicators: watchingAverage(3).indicators })
  closes.read = true
  later(11 * 60_000)
  await poll(yahooQuote(99, { time: 3_000 }))
  expect(fired()).toEqual([])
})

test('Should start over from its next price with a symbol watched again after its last alert went while on the backup', async () => {
  const { poll, ticked, fired, save } = await polling(stateWith({ KO: [far] }))
  await poll(yahooQuote(99, { time: 1_000 }))
  await poll(backupQuote(99, 2_000))
  await save(koLines())
  await save(koLines(level('k', 100)))
  await ticked(100.1, 3_000)
  expect(fired()).toEqual([])
  await ticked(99.9, 4_000)
  expect(fired()).toEqual([[99.9, 'down']])
})

test('Should still hold the only alert of a symbol set while on the backup, once the backup prices it again', async () => {
  const { poll, fired, save } = await polling(stateWith({ KO: [far] }))
  await poll(yahooQuote(101, { time: 1_000 }))
  await poll(backupQuote(98, 2_000))
  await save(koLines())
  await save(koLines(level('k', 100)))
  await poll(backupQuote(98.2, 3_000))
  await poll(yahooQuote(98.3, { time: 4_000 }))
  expect(fired()).toEqual([])
})

test('Should compare Yahoo with its last price as ever for a line set while no backup priced the symbol', async () => {
  const { poll, fired, save } = await polling(stateWith({ KO: [far] }))
  await poll(yahooQuote(101, { time: 1_000 }))
  await save(koLines(far, level('k', 100)))
  await poll(yahooQuote(99, { time: 2_000 }))
  expect(fired()).toEqual([[99, 'down']])
})

const NOW = Date.parse('2026-11-24T15:00:00Z')

test('Should neither announce nor save anything on the prices of a backup alone', async () => {
  const initial: AppState = {
    ...watchingAverage(),
    ...koLines(level('k', 100), level('d', 100, { alertRepeat: true } as Partial<Drawing>)),
    indicatorAlerts: { KO: [averageAlert, moveAlert] },
  }
  const { poll, fired, box } = await polling(initial, flat)
  for (const [index, price] of [101, 98, 102, 90, 120].entries()) await poll(backupQuote(price, index + 1, { change: price - 100 }))
  await poll(backupQuote(98, 0, { time: undefined }))
  await poll(backupQuote(101, 0, { time: undefined }))
  expect(box.quotesAsked).toHaveLength(7)
  expect(fired()).toEqual([])
  expect(box.saves).toBe(0)
  expect(box.state).toEqual(initial)
})

test('Should announce a daily line crossed while on the backup once, when Yahoo is back another day', async () => {
  const { poll, fired, nextDay } = await polling(stateWith({ KO: [level('k', 100, { alertRepeat: true } as Partial<Drawing>)] }))
  await poll(yahooQuote(101, { time: 1_000 }))
  await poll(backupQuote(101, 2_000))
  await poll(backupQuote(99, 3_000))
  nextDay()
  await poll(backupQuote(98, 4_000))
  await poll(yahooQuote(98.2, { time: 5_000 }))
  await poll(yahooQuote(98.1, { time: 6_000 }))
  expect(fired()).toEqual([[98.2, 'down']])
})

test('Should say nothing more of a line armed anew after it was announced, whatever the backup says next', async () => {
  const { poll, fired, save } = await polling(stateWith({ KO: [level('k', 100)] }))
  await poll(yahooQuote(99, { time: 1_000 }))
  await poll(backupQuote(101, 2_000))
  await poll(yahooQuote(101.5, { time: 3_000 }))
  await save(koLines(level('k', 100)))
  await poll(yahooQuote(101.6, { time: 4_000 }))
  await poll(backupQuote(98, 5_000))
  expect(fired()).toEqual([[101.5, 'up']])
})

test('Should announce what a live tick crossed once, though the line is armed anew and the backup says its price next', async () => {
  const { poll, ticked, fired, save } = await polling(stateWith({ KO: [level('k', 100)] }))
  await poll(yahooQuote(101, { time: 1_000 }))
  await poll(backupQuote(101, 2_000))
  await ticked(99, 3_000)
  await save(koLines(level('k', 100)))
  await ticked(99.1, 4_000)
  await poll(backupQuote(99.2, 5_000))
  await poll(yahooQuote(99.3, { time: 6_000 }))
  expect(fired()).toEqual([[99, 'down']])
})

test('Should not judge a line armed after live ticks against the older prices of the backup', async () => {
  const { poll, ticked, fired, save } = await polling(stateWith({ KO: [far] }))
  await poll(yahooQuote(101, { time: 1_000 }))
  await poll(backupQuote(101, 2_000))
  await ticked(99, 3_000)
  await save(koLines(far, level('k', 100)))
  await ticked(98.9, 4_000)
  await poll(backupQuote(98.8, 5_000))
  expect(fired()).toEqual([])
  await ticked(100.2, 6_000)
  expect(fired()).toEqual([[100.2, 'up']])
})

test('Should say nothing more the next day of a daily line a live tick announced while on the backup', async () => {
  const { poll, ticked, fired, nextDay } = await polling(stateWith({ KO: [level('k', 100, { alertRepeat: true } as Partial<Drawing>)] }))
  await poll(yahooQuote(101, { time: 1_000 }))
  await poll(backupQuote(101, 2_000))
  await ticked(99, 3_000)
  nextDay()
  await ticked(98.5, 4_000)
  await poll(backupQuote(98, 5_000))
  expect(fired()).toEqual([[99, 'down']])
})

test('Should not take a tick said again on joining, from before the backup, for a price of a line set meanwhile', async () => {
  const { poll, ticked, fired, save, channel, box } = await polling(stateWith({ KO: [far] }))
  await ticked(101, 1)
  channel.replayed = [{ ...tick('KO', 101), time: 1 }]
  await poll(backupQuote(98, 2_000))
  await save(koLines(far, level('k', 100)))
  await save({ lines: { ...box.state.lines, PEP: [level('p', 50)] } })
  expect(box.joined).toHaveLength(2)
  await poll(yahooQuote(98.3, { time: 3_000 }))
  await save({ lines: { ...box.state.lines, XOM: [level('x', 50)] } })
  expect(box.joined).toHaveLength(3)
  expect(fired()).toEqual([])
  expect(box.state.lines.KO[1]).toHaveProperty('alert', true)
  await ticked(100.1, 4_000)
  expect(fired()).toEqual([[100.1, 'up']])
})

test('Should not take a tick said again on joining, from before the backup, for a price of a line armed anew', async () => {
  const { poll, ticked, fired, save, channel, box } = await polling(stateWith({ KO: [level('k', 100)] }))
  await ticked(99, 1)
  channel.replayed = [{ ...tick('KO', 99), time: 1 }]
  await poll(backupQuote(101, 0, { time: undefined }))
  await poll(yahooQuote(101.5, { time: 3_000 }))
  expect(fired()).toEqual([[101.5, 'up']])
  await save({ lines: { KO: [level('k', 100)], PEP: [level('p', 50)] } })
  expect(box.joined.at(-1)).toEqual(['KO', 'PEP'])
  expect(fired()).toEqual([[101.5, 'up']])
})

test('Should not take a tick said again on joining for a price of an average alert switched on while on the backup', async () => {
  const off = { ...watchingAverage(), indicatorAlerts: { KO: [{ ...averageAlert, armed: false }] } }
  const { poll, ticked, fired, save, channel, box } = await polling(off, flat)
  await ticked(101, 1)
  channel.replayed = [{ ...tick('KO', 101), time: 1 }]
  await poll(backupQuote(98, 2_000))
  await save({ indicatorAlerts: { KO: [averageAlert] } })
  await poll(yahooQuote(98.2, { time: 3_000 }))
  await save({ lines: { ...box.state.lines, PEP: [level('p', 50)] } })
  expect(box.joined).toHaveLength(2)
  expect(fired()).toEqual([])
  await ticked(102, 4_000)
  expect(fired()).toEqual([[102, 'up']])
})

test('Should not judge an average alert whose length changed while on the backup against the older price', async () => {
  const { poll, fired, save } = await polling(watchingAverage(), flat)
  await poll(yahooQuote(101, { time: 1_000 }))
  await poll(backupQuote(98, 2_000))
  await save({ indicators: watchingAverage(3).indicators })
  await poll(yahooQuote(99, { time: 3_000 }))
  expect(fired()).toEqual([])
})

test('Should announce a day move once Yahoo is back, and nothing more when it is armed anew', async () => {
  const { poll, fired, save } = await polling({ ...stateWith({ KO: [far] }), indicatorAlerts: { KO: [moveAlert] } })
  await poll(yahooQuote(100, { time: 1_000 }))
  await poll(backupQuote(106, 2_000, { change: 6 }))
  expect(fired()).toEqual([])
  await poll(yahooQuote(106.3, { time: 3_000 }))
  await save({ indicatorAlerts: { KO: [moveAlert] } })
  await poll(backupQuote(106.2, 4_000, { change: 6.2 }))
  await poll(yahooQuote(106.4, { time: 5_000 }))
  expect(fired()).toEqual([[106.3, 'up']])
})

test('Should take a tick said again on joining as ever while no backup priced the symbol', async () => {
  const { ticked, fired, save, channel } = await polling(stateWith({}))
  channel.replayed = [{ ...tick('KO', 99), time: 1 }]
  await save(koLines(level('k', 100)))
  await ticked(101, 2_000)
  expect(fired()).toEqual([[101, 'up']])
})

test('Should not judge a tick said again on joining against a newer price of a symbol already watched', async () => {
  const { poll, ticked, fired, save, channel, box } = await polling(stateWith({ KO: [far] }))
  await ticked(101, 1_000)
  await poll(yahooQuote(99, { time: 2_000 }))
  await save(koLines(far, level('k', 100)))
  channel.replayed = [{ ...tick('KO', 101), time: 1_000 }]
  await save({ lines: { ...box.state.lines, PEP: [level('p', 50)] } })
  expect(box.joined).toHaveLength(2)
  expect(fired()).toEqual([])
  await ticked(100.5, 3_000)
  expect(fired()).toEqual([[100.5, 'up']])
})

test('Should forget the price of a symbol no longer watched, so that an alert set on it later starts from its next price', async () => {
  const { poll, ticked, fired, save } = await polling(stateWith({ KO: [level('k', 100)] }))
  await ticked(101, 1_000)
  await save({ lines: {} })
  await save(koLines(level('k2', 100)))
  await poll(yahooQuote(99, { time: 5_000 }))
  expect(fired()).toEqual([])
  await ticked(100.5, 6_000)
  expect(fired()).toEqual([[100.5, 'up']])
})

test('Should not remember a price told for a symbol that no alert watches', async () => {
  const { box, monitor } = harness(stateWith({}), { quotes: [yahooQuote(99)] })
  await monitor.start()
  await monitor.check({ KO: 101 })
  box.state = stateWith({ KO: [level('k', 100)] }, 6)
  monitor.stateSaved(box.state)
  box.poll?.()
  await monitor.settled()
  expect(box.announced).toEqual([])
})

test('Should forget the readings of an average alert switched off, so that switched on again it starts from its next price', async () => {
  const { poll, fired, save } = await polling({ ...watchingAverage(), lines: {} }, flat)
  await poll(yahooQuote(101, { time: 1_000 }))
  await save({ indicatorAlerts: { KO: [{ ...averageAlert, armed: false }] } })
  await save({ indicatorAlerts: { KO: [averageAlert] } })
  await poll(yahooQuote(99, { time: 3_000 }))
  expect(fired()).toEqual([])
  await poll(yahooQuote(101, { time: 4_000 }))
  expect(fired()).toEqual([[101, 'up']])
})

test('Should not keep the reading of an average alert switched off while its closes were loading', async () => {
  let loaded = (_closes: DailyCloses) => {}
  const loading = new Promise<DailyCloses>((done) => {
    loaded = done
  })
  const { box, monitor, poll, fired, save } = await polling({ ...watchingAverage(), lines: {} }, () => loading)
  box.send?.([{ ...tick('KO', 101), time: 1_000 }])
  await new Promise<void>((done) => setTimeout(done, 0))
  box.state = { ...box.state, indicatorAlerts: { KO: [{ ...averageAlert, armed: false }] }, rev: box.state.rev + 1 }
  monitor.stateSaved(box.state)
  loaded(await flat())
  await monitor.settled()
  await save({ indicatorAlerts: { KO: [averageAlert] } })
  await poll(yahooQuote(99, { time: 3_000 }))
  expect(fired()).toEqual([])
})

test('Should not announce again a day move armed anew the same day on a symbol with no other alert', async () => {
  const { poll, fired, save } = await polling({ ...stateWith({}), indicatorAlerts: { KO: [moveAlert] } }, flat)
  await poll(yahooQuote(106, { time: 1_000, change: 6 }))
  expect(fired()).toEqual([[106, 'up']])
  await save({ indicatorAlerts: { KO: [moveAlert] } })
  await poll(yahooQuote(106.2, { time: 2_000, change: 6.2 }))
  expect(fired()).toEqual([[106, 'up']])
})

test('Should keep hearing the live channel after a backup gives a time far in the future', async () => {
  const { poll, ticked, fired } = await polling(stateWith({ KO: [level('k', 100)] }))
  await ticked(101, NOW - 2_000)
  await poll(backupQuote(98, NOW * 1000))
  await ticked(99, NOW + 1_000)
  expect(fired()).toEqual([[99, 'down']])
})

const partial = (readable: AppState) => unreadableState({ id: 'p', kind: 'parts', parts: ['notes'] }, readable)

const lost = () => unreadableState({ id: 'l', kind: 'json', parts: [] }, null)

const looks = async (monitor: ReturnType<typeof harness>['monitor']) => {
  await new Promise<void>((done) => setTimeout(done, 0))
  await monitor.settled()
}

test('Should watch the alerts in the readable part of settings it cannot read in full', async () => {
  const readable = stateWith({ KO: [level('k', 100)] })
  const { box, monitor } = harness(stateWith({}))
  box.broken = partial(readable)
  await monitor.start()
  expect(box.joined).toEqual([['KO']])
  box.send?.([tick('KO', 99)])
  box.send?.([tick('KO', 101)])
  await monitor.settled()
  expect(box.announced.map((alert) => [alert.symbol, alert.price])).toEqual([['KO', 101]])
})

test.each([
  ['nothing of them can be read', lost()],
  ['only part of them can be read', partial(stateWith({ PEP: [level('p', 50)] }))],
  ['they cannot be read at all', new Error('busy')],
])('Should watch the settings within a poll of their being right, started while %s', async (_name, broken) => {
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100)] }))
  box.broken = broken
  await monitor.start().catch(() => undefined)
  box.poll?.()
  await looks(monitor)
  expect(box.joined.flat()).not.toContain('KO')
  box.broken = null
  box.poll?.()
  await looks(monitor)
  expect(box.joined.at(-1)).toEqual(['KO'])
  const reads = box.reads
  box.poll?.()
  await looks(monitor)
  expect(box.reads).toBe(reads)
})

test('Should stop reading again once a save has told what the settings are', async () => {
  const { box, monitor } = harness(stateWith({}))
  box.broken = lost()
  await monitor.start()
  monitor.stateSaved(stateWith({ AAPL: [level('a', 300)] }, 6))
  const reads = box.reads
  box.poll?.()
  await looks(monitor)
  expect(box.reads).toBe(reads)
  expect(box.joined).toEqual([['AAPL']])
})

test('Should keep what a save left over a read still under way', async () => {
  const { box, monitor } = harness(stateWith({ KO: [level('k', 100)] }))
  let open = () => undefined as void
  box.held = new Promise<void>((done) => (open = done))
  const starting = monitor.start()
  monitor.stateSaved(stateWith({ AAPL: [level('a', 300)] }, 6))
  open()
  await starting
  expect(box.joined).toEqual([['AAPL']])
})

// A price that goes back and forth over the level.
const crossing = async ({ box, monitor }: ReturnType<typeof harness>, times = 10) => {
  for (let turn = 0; turn < times; turn += 1) {
    box.send?.([{ ...tick('KO', turn % 2 === 0 ? 99 : 101), time: turn + 1 }])
    await monitor.settled()
  }
}

test.each([
  ['started on them', true, {}],
  ['spoiled while running', false, {}],
  ['spoiled while running, with an alert that repeats', false, { alertRepeat: true }],
] as const)('Should tell once of an alert it cannot write down, over settings %s', async (_name, before, over) => {
  const armed = stateWith({ KO: [level('k', 100, over as Partial<Drawing>)] })
  const made = harness(armed)
  if (before) made.box.broken = partial(armed)
  await made.monitor.start()
  made.box.broken = partial(armed)
  const reads = made.box.reads
  await crossing(made)
  expect(made.box.announced).toHaveLength(1)
  // The file is read to record it, once and not at each crossing.
  expect(made.box.reads - reads).toBe(1)
})

test('Should take the word of the file again once it can be read, after an alert it could not write down', async () => {
  const armed = stateWith({ KO: [level('k', 100)] })
  const made = harness(armed)
  await made.monitor.start()
  made.box.broken = partial(armed)
  await crossing(made)
  made.box.broken = null
  made.box.poll?.()
  await looks(made.monitor)
  // The file still has the alert on.
  await crossing(made, 2)
  expect(made.box.announced).toHaveLength(2)
  expect(made.box.state.lines.KO[0]).not.toHaveProperty('alert')
})

test('Should read the file once for an alert past its last day that it cannot take off', async () => {
  const armed = stateWith({ KO: [level('k', 100), level('x', 500, { alertUntil: '2026-01-01' } as Partial<Drawing>)] })
  const made = harness(armed)
  await made.monitor.start()
  made.box.broken = partial(armed)
  const reads = made.box.reads
  for (let turn = 0; turn < 5; turn += 1) {
    made.box.send?.([{ ...tick('KO', 90 + turn), time: turn + 1 }])
    await made.monitor.settled()
  }
  expect(made.box.reads - reads).toBe(1)
  expect(made.box.announced).toEqual([])
})
