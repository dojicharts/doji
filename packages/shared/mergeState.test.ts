import { expect, test } from 'vitest'
import { type Prefer, mergeDocs, mergeOver } from './mergeState'
import { normalizeState } from './normalizeState'
import { STATE_FORMAT, type StateDoc, docOf, knownOf } from './stateDoc'
import { richState } from './stateSamples'
import { type AlertEvent, type AppState, DEFAULT_STATE, type HorizontalLine, type ListItem } from './types'

const doc = (state: AppState): StateDoc => docOf(state)

const merge = (base: AppState, mine: AppState, theirs: AppState, prefer: Prefer = 'mine'): AppState => {
  const result = mergeDocs(doc(base), doc(mine), doc(theirs), prefer)
  if (!result) throw new Error('cannot merge')
  return normalizeState(result.fields)
}

const state = (over: Partial<AppState> = {}): AppState => normalizeState({ ...DEFAULT_STATE, ...over })

const level = (id: string, value: number, over: Partial<HorizontalLine> = {}): HorizontalLine => ({
  id,
  kind: 'hline',
  pane: 'price',
  timeframe: 'D',
  value,
  color: '#FFFFFF',
  width: 2,
  pricedAt: '2026-11-01',
  ...over,
})

const lines = (...drawings: HorizontalLine[]): AppState => state({ lines: { KO: drawings } })

const symbol = (name: string): ListItem => ({ symbol: name, name, exchange: 'NYSE' })

const listed = (...names: string[]): AppState => state({ watchlists: [{ id: 'default', name: 'Watchlist', items: names.map(symbol) }] })

const itemsOf = (merged: AppState): string[] => merged.watchlists[0].items.map((item) => ('symbol' in item ? item.symbol : item.id))

// A second set of settings that differs from the rich one in about every part.
const changed = (): AppState => {
  const rich = richState()
  return normalizeState({
    ...rich,
    theme: 'midnight',
    symbol: 'MSFT',
    watchlists: [
      { id: 'b', name: 'Tech', items: [symbol('MSFT')] },
      { ...rich.watchlists[0], name: 'Money', items: [symbol('KO'), symbol('SAN.MC'), symbol('BBVA.MC')] },
    ],
    lines: { MSFT: [level('m', 5)], KO: [...rich.lines.KO.slice(2), level('x', 70)] },
    notes: { MSFT: 'new' },
    flags: { KO: 'blue' },
    holdings: {},
    indicators: { ...rich.indicators, sma: [], rsi: { visible: false, hidden: false, length: 9, showMa: false } },
    chart: { ...rich.chart, type: 'line' },
    watchlistColumns: ['gain'],
    filters: [],
    activeFilterId: null,
    alertHistory: [],
  })
}

test.each([
  ['the rich settings', richState(), changed()],
  ['the other way round', changed(), richState()],
])('Should take the only side that changed, from %s', (_name, base, other) => {
  for (const prefer of ['mine', 'theirs'] as const) {
    expect(merge(base, other, base, prefer)).toEqual(other)
    expect(merge(base, base, other, prefer)).toEqual(other)
    expect(merge(base, other, other, prefer)).toEqual(other)
  }
})

test.each(['mine', 'theirs'] as const)('Should give the same again when merged a second time, preferring %s', (prefer) => {
  const base = richState()
  const mine = state({ ...base, theme: 'doji', notes: { KO: 'mine', AAPL: 'a' }, lines: { KO: [...base.lines.KO, level('new', 1)] } })
  const theirs = changed()
  const first = merge(base, mine, theirs, prefer)
  // As after a merge written here whose upload failed.
  expect(merge(base, first, theirs, prefer)).toEqual(first)
  expect(merge(base, first, theirs, 'mine')).toEqual(first)
})

test('Should keep what each side changed, field by field', () => {
  const base = richState()
  const mine = state({ ...base, theme: 'midnight', notes: { KO: 'thesis', AAPL: 'mine' }, indicators: { ...base.indicators, volume: { visible: false, hidden: false } } })
  const theirs = state({
    ...base,
    symbol: 'MSFT',
    flags: { KO: 'red', AAPL: 'blue' },
    indicators: { ...base.indicators, rsi: { ...base.indicators.rsi, length: 9 } },
    chart: { ...base.chart, invert: true },
  })
  const merged = merge(base, mine, theirs)
  expect(merged).toMatchObject({
    theme: 'midnight',
    symbol: 'MSFT',
    notes: { KO: 'thesis', AAPL: 'mine' },
    flags: { KO: 'red', AAPL: 'blue' },
    indicators: { volume: { visible: false }, rsi: { length: 9 } },
    chart: { invert: true },
  })
})

test('Should merge an indicator hidden on one computer with its length changed on another', () => {
  const base = richState()
  const mine = state({ ...base, indicators: { ...base.indicators, bollinger: { ...base.indicators.bollinger, hidden: true } } })
  const theirs = state({ ...base, indicators: { ...base.indicators, bollinger: { ...base.indicators.bollinger, length: 30 } } })
  expect(merge(base, mine, theirs).indicators.bollinger).toMatchObject({ hidden: true, length: 30 })
})

test.each([
  ['mine', 'light'],
  ['theirs', 'midnight'],
] as const)('Should let the preferred side (%s) decide only the field both changed', (prefer, theme) => {
  const merged = merge(state(), state({ theme: 'light', symbol: 'KO' }), state({ theme: 'midnight', timeframe: 'W' }), prefer)
  expect(merged).toMatchObject({ theme, symbol: 'KO', timeframe: 'W' })
})

test.each([
  ['notes', (text: string | null) => state({ notes: (text ? { KO: text } : {}) as AppState['notes'] }), (merged: AppState) => merged.notes.KO],
  ['flags', (text: string | null) => state({ flags: (text ? { KO: text } : {}) as AppState['flags'] }), (merged: AppState) => merged.flags.KO],
  ['drawings', (text: string | null) => (text ? lines(level('a', 1, { text })) : lines()), (merged: AppState) => (merged.lines.KO?.[0] as HorizontalLine | undefined)?.text],
])('Should drop what one side removed among the %s, unless the other changed it', (_name, having, read) => {
  const [before, after] = ['red', 'blue']
  expect(read(merge(having(before), having(null), having(before)))).toBeUndefined()
  expect(read(merge(having(before), having(before), having(null)))).toBeUndefined()
  expect(read(merge(having(before), having(null), having(after)))).toBe(after)
  expect(read(merge(having(before), having(after), having(null), 'theirs'))).toBe(after)
})

test('Should keep the drawings added on both sides, whatever became of the others of their symbol', () => {
  const base = lines(level('a', 1), level('b', 2))
  const mine = lines()
  const theirs = lines(level('a', 1), level('b', 2), level('c', 3))
  expect(merge(base, mine, theirs).lines.KO.map((drawing) => drawing.id)).toEqual(['c'])
  expect(merge(state(), lines(level('a', 1)), lines(level('c', 3))).lines.KO.map((drawing) => drawing.id).sort()).toEqual(['a', 'c'])
  expect(merge(base, mine, base).lines).toEqual({})
})

test('Should never mix where a drawing is from two changes', () => {
  const trend = (p1: number, p2: number) =>
    state({ lines: { KO: [{ id: 't', pane: 'price', timeframe: 'D', color: '#FFFFFF', width: 2, pricedAt: '2026-11-01', extendRight: false, p1: { date: '2026-11-02', value: p1 }, p2: { date: '2026-11-20', value: p2 } }] } })
  expect(merge(trend(1, 2), trend(5, 2), trend(1, 9), 'mine').lines.KO[0]).toMatchObject({ p1: { value: 5 }, p2: { value: 2 } })
  expect(merge(trend(1, 2), trend(5, 2), trend(1, 9), 'theirs').lines.KO[0]).toMatchObject({ p1: { value: 1 }, p2: { value: 9 } })
})

test('Should keep both a disarmed alert and the new colour of its line', () => {
  const armed = level('a', 60, { alert: true, alertRepeat: true })
  const merged = merge(lines(armed), lines(level('a', 60)), lines({ ...armed, color: '#000000' }))
  expect(merged.lines.KO[0]).toEqual(level('a', 60, { color: '#000000' }))
})

const armed = (value: number, over: Partial<HorizontalLine> = {}) => level('a', value, { alert: true, ...over })
const repeating = (value: number, over: Partial<HorizontalLine> = {}) => armed(value, { alertRepeat: true, ...over })
const BLACK = { color: '#000000' }
const TODAY = { alertFiredOn: '2026-11-29' }

// What both sides come from, two changes of it, and the drawing that stays when the one or the other change is the
// later one. A one-time alert that fired, or was turned off, leaves a drawing without an alert.
test.each<[string, HorizontalLine, HorizontalLine, HorizontalLine, HorizontalLine, HorizontalLine?]>([
  ['a moved line, armed, over its firing where it was', armed(60), armed(70), level('a', 60), armed(70)],
  ['a moved line, armed, over its being turned off', repeating(60), repeating(70), level('a', 60), repeating(70)],
  ['the firing of a line only recoloured', armed(60), armed(60, BLACK), level('a', 60), level('a', 60, BLACK)],
  ['the day of firing of a repeating line only recoloured', repeating(60), repeating(60, BLACK), repeating(60, TODAY), repeating(60, { ...BLACK, ...TODAY })],
  ['the place and alert of the later of two moves', armed(60), armed(70), level('a', 80), armed(70), level('a', 80)],
  ['a moved line with the alert set anew on the other', armed(60), armed(70), repeating(60), repeating(70)],
  ['a repetition set while it fired', armed(60), repeating(60), level('a', 60), repeating(60)],
  ['an end date set while it fired', armed(60), armed(60, { alertUntil: '2026-12-31' }), level('a', 60), armed(60, { alertUntil: '2026-12-31' })],
  ['a repeating line moved on the day it fired where it was', repeating(60), repeating(70), repeating(60, TODAY), repeating(70)],
  ['the later of a firing and a turning off', repeating(60), repeating(60, TODAY), level('a', 60), repeating(60, TODAY), level('a', 60)],
  ['the later of two firings', repeating(60), repeating(60, TODAY), repeating(60, { alertFiredOn: '2026-11-28' }), repeating(60, TODAY), repeating(60, { alertFiredOn: '2026-11-28' })],
  ['the later of an end date set and a firing, of an alert still on', repeating(60), repeating(60, { alertUntil: '2026-12-31' }), repeating(60, TODAY), repeating(60, { alertUntil: '2026-12-31' }), repeating(60, TODAY)],
  ['a one-time alert off after it fired on both', armed(60), level('a', 60), level('a', 60), level('a', 60)],
])('Should keep %s', (_name, base, one, other, whenOne, whenOther = whenOne) => {
  const kept = (mine: HorizontalLine, theirs: HorizontalLine, prefer: Prefer) =>
    merge(lines(base), lines(mine), lines(theirs), prefer).lines.KO[0]
  expect([kept(one, other, 'mine'), kept(other, one, 'theirs')]).toEqual([whenOne, whenOne])
  expect([kept(one, other, 'theirs'), kept(other, one, 'mine')]).toEqual([whenOther, whenOther])
})

test('Should never mix the alert of a drawing from two changes', () => {
  const armed = (over: Partial<HorizontalLine>) => lines(level('a', 60, { alert: true, ...over }))
  const merged = merge(armed({}), armed({ alertRepeat: true }), armed({ alertUntil: '2026-12-01' }), 'theirs')
  expect(merged.lines.KO[0]).toEqual(level('a', 60, { alert: true, alertUntil: '2026-12-01' }))
})

test('Should merge the entries of a list one by one', () => {
  const base = state({ indicatorAlerts: { KO: [{ id: 'i', kind: 'rsi', value: 30, armed: true }] } })
  const fired = state({ indicatorAlerts: { KO: [{ id: 'i', kind: 'rsi', value: 30, armed: false }] } })
  const moved = state({ indicatorAlerts: { KO: [{ id: 'i', kind: 'rsi', value: 25, armed: true }] } })
  expect(merge(base, fired, moved).indicatorAlerts.KO).toEqual([{ id: 'i', kind: 'rsi', value: 25, armed: false }])
})

test('Should merge the name and the symbols of a list changed on both sides', () => {
  const base = listed('KO', 'PEP')
  const renamed = state({ watchlists: [{ ...base.watchlists[0], name: 'Drinks' }] })
  const longer = listed('KO', 'PEP', 'MNST')
  const merged = merge(base, renamed, longer)
  expect(merged.watchlists).toHaveLength(1)
  expect(merged.watchlists[0].name).toBe('Drinks')
  expect(itemsOf(merged)).toEqual(['KO', 'PEP', 'MNST'])
})

test('Should keep the order of the side that changed it, with what the other added in its place', () => {
  const base = listed('A', 'B', 'C')
  const reordered = listed('C', 'A', 'B')
  const added = listed('A', 'X', 'B', 'C', 'Y')
  expect(itemsOf(merge(base, reordered, added))).toEqual(['C', 'Y', 'A', 'X', 'B'])
  expect(itemsOf(merge(base, added, reordered))).toEqual(['C', 'Y', 'A', 'X', 'B'])
  expect(itemsOf(merge(base, listed('Z', 'A', 'B', 'C'), base))).toEqual(['Z', 'A', 'B', 'C'])
  expect(itemsOf(merge(base, listed('B', 'A', 'C'), listed('A', 'C', 'B'), 'mine'))).toEqual(['B', 'A', 'C'])
  expect(itemsOf(merge(base, listed('B', 'A', 'C'), listed('A', 'C', 'B'), 'theirs'))).toEqual(['A', 'C', 'B'])
  expect(itemsOf(merge(base, listed('A', 'B', 'C', 'M'), listed('A', 'B', 'C', 'T')))).toEqual(['A', 'B', 'C', 'M', 'T'])
})

test('Should lose none of the entries listed twice', () => {
  const twice = listed('KO', 'PEP', 'KO')
  expect(itemsOf(merge(twice, twice, listed('KO', 'PEP', 'KO', 'MNST')))).toEqual(['KO', 'PEP', 'KO', 'MNST'])
})

test('Should keep the columns and the kinds of pattern each side added and drop those removed', () => {
  const base = state({ watchlistColumns: ['rsi', 'earnings'] })
  const mine = state({ watchlistColumns: ['earnings', 'gain'] })
  const theirs = state({
    watchlistColumns: ['rsi', 'earnings', 'level'],
    indicators: { ...DEFAULT_STATE.indicators, patterns: { visible: true, kinds: ['doji'] } },
  })
  const merged = merge(base, mine, theirs)
  expect(merged.watchlistColumns).toEqual(['earnings', 'level', 'gain'])
  expect(merged.indicators.patterns).toEqual({ visible: true, kinds: ['doji'] })
})

const event = (id: string, at: string, over: Partial<AlertEvent> = {}): AlertEvent => ({
  id,
  symbol: 'KO',
  level: 60,
  price: 60.1,
  direction: 'up',
  at,
  text: null,
  ...over,
})

const history = (...events: AlertEvent[]): AppState => state({ alertHistory: events })

const idsOf = (merged: AppState): string[] => merged.alertHistory.map((entry) => entry.id)

test('Should keep once a crossing both computers recorded, newest first', () => {
  const old = event('old', '2026-11-20T10:00:00.000Z')
  const mine = history(event('mine', '2026-11-29T10:01:30.000Z', { price: 60.4 }), old)
  const theirs = history(event('later', '2026-11-29T11:00:00.000Z', { symbol: 'PEP' }), event('theirs', '2026-11-29T10:00:00.000Z'), old)
  expect(idsOf(merge(history(old), mine, theirs))).toEqual(['later', 'theirs', 'old'])
})

test('Should match the crossings of an indicator by its name, whatever level each computer worked out', () => {
  const at = '2026-11-29T10:00:00.000Z'
  const label = 'Price crosses SMA 50'
  expect(idsOf(merge(history(), history(event('m', at, { label, level: 59.9 })), history(event('t', at, { label }))))).toEqual(['t'])
})

test.each([
  ['more than two minutes apart', { at: '2026-11-29T10:02:00.001Z' }],
  ['the other way', { direction: 'down' as const }],
  ['of another symbol', { symbol: 'PEP' }],
  ['at another level', { level: 61 }],
  ['of another line', { text: 'R2' }],
])('Should keep two crossings %s', (_name, over) => {
  const at = '2026-11-29T10:00:00.000Z'
  expect(idsOf(merge(history(), history(event('m', at, over)), history(event('t', at))))).toHaveLength(2)
})

test.each(['mine', 'theirs'] as const)('Should keep the receipt of an alert told on one computer when merging, preferring %s', (prefer) => {
  const alert = event('a', '2026-11-25T15:00:00.000Z', { telegram: 'aaaaaaaaaaaa' })
  const [before, told] = [history(alert), history({ ...alert, told: true })]
  expect(merge(before, told, before, prefer).alertHistory).toEqual(told.alertHistory)
  expect(merge(before, before, told, prefer).alertHistory).toEqual(told.alertHistory)
  expect(told.alertHistory[0].told).toBe(true)
})

test.each([
  ['the same crossing recorded by the computer that won in Drive', [event('b', '2026-11-25T15:00:30.000Z', { telegram: 'aaaaaaaaaaaa' })], ['b']],
  ['the history cleared in Drive', [], []],
])('Should not bring back through its receipt an alert Drive dropped: %s', (_name, drive, expected) => {
  const alert = event('a', '2026-11-25T15:00:00.000Z', { telegram: 'aaaaaaaaaaaa' })
  const base = history(alert)
  const there = history(...drive)
  expect(idsOf(merge(base, history(alert), there))).toEqual(expected)
  expect(idsOf(merge(base, history({ ...alert, told: true }), there))).toEqual(expected)
  expect(idsOf(merge(base, there, history({ ...alert, told: true })))).toEqual(expected)
})

test('Should pair each crossing with one at most', () => {
  const at = '2026-11-29T10:00:00.000Z'
  expect(idsOf(merge(history(), history(event('a', at), event('b', at)), history(event('t', at))))).toHaveLength(2)
})

test('Should keep the history cleared, but for what fired since', () => {
  const old = event('old', '2026-11-20T10:00:00.000Z')
  const fresh = event('fresh', '2026-11-29T10:00:00.000Z')
  expect(idsOf(merge(history(old), history(), history(fresh, old)))).toEqual(['fresh'])
  expect(idsOf(merge(history(old), history(old), history()))).toEqual([])
})

test('Should take as unsaid a setting a side does not state', () => {
  const base = doc(state({ theme: 'light', notes: { KO: 'n' } }))
  const silent = docOf({ symbol: 'MSFT', indicators: { rsi: { length: 9 } } })
  const theirs = doc(state({ theme: 'midnight', flags: { KO: 'red' } }))
  for (const [mine, other] of [
    [silent, theirs],
    [theirs, silent],
  ]) {
    const merged = mergeDocs(base, mine, other, 'mine')
    expect(merged?.fields).toMatchObject({ theme: 'midnight', symbol: 'MSFT', flags: { KO: 'red' }, indicators: { rsi: { length: 9 }, volume: { visible: true } } })
  }
})

test('Should keep the fields it does not know, and bring back those an old doji dropped', () => {
  const base = docOf({ ...DEFAULT_STATE, future: { a: 1 } })
  const mine = docOf({ ...DEFAULT_STATE, symbol: 'KO', future: { a: 1 } })
  const dropped = docOf(DEFAULT_STATE)
  expect(mergeDocs(base, mine, dropped, 'theirs')?.fields).toMatchObject({ symbol: 'KO', future: { a: 1 } })
  const newer = docOf({ ...DEFAULT_STATE, future: { a: 2 }, other: 1 })
  expect(mergeDocs(base, mine, newer, 'mine')?.fields).toMatchObject({ future: { a: 2 }, other: 1 })
})

const lists = (count: number, from = 0) => Array.from({ length: count }, (_, index) => ({ id: `l${from + index}`, name: 'L', items: [] }))

test.each([
  ['watchlists', (from: number) => state({ watchlists: lists(11, from) })],
  ['filters', (from: number) => state({ filters: Array.from({ length: 16 }, (_, index) => ({ id: `f${from + index}`, name: 'F', scope: 'all', conditions: [{ field: 'rsi', op: 'below', value: 30 }] })) })],
  ['averages', (from: number) => state({ indicators: { ...DEFAULT_STATE.indicators, sma: Array.from({ length: 4 }, (_, index) => ({ id: `s${from + index}`, length: 20, color: '#FFFFFF', width: 1 })) } })],
])('Should refuse a merge with more %s than doji keeps', (_name, having) => {
  const none = doc(state())
  expect(mergeDocs(none, doc(having(0)), doc(having(100)), 'mine')).toBeNull()
})

test('Should merge a copy of an earlier doji that still holds a market ticker, however long', () => {
  const base = doc(state())
  const mine = doc(state({ theme: 'light' }))
  const items = Array.from({ length: 13 }, (_, index) => ({ symbol: `S${index}`, name: 'S' }))
  const theirs = docOf({ ...state({ symbol: 'KO' }), ticker: { visible: true, items }, doji: { holds: 2 } })
  const merged = mergeDocs(base, mine, theirs, 'mine')
  expect(merged).not.toBeNull()
  expect(merged?.fields).toMatchObject({ theme: 'light', symbol: 'KO' })
  expect(merged?.fields.ticker).toEqual({ visible: true, items })
})

test('Should refuse a merge that would leave no watchlist', () => {
  const base = state({ watchlists: lists(2) })
  const [first, second] = base.watchlists
  expect(mergeDocs(doc(base), doc(state({ watchlists: [second] })), doc(state({ watchlists: [first] })), 'mine')).toBeNull()
})

test('Should settle on a list that exists when the one in view was removed', () => {
  const base = state({ watchlists: lists(2), activeWatchlistId: 'l0' })
  const removed = state({ watchlists: [base.watchlists[1]], activeWatchlistId: 'l1' })
  expect(merge(base, removed, base).activeWatchlistId).toBe('l1')
})

const newer = (): Record<string, unknown> => ({
  ...knownOf(lines(level('a', 1), level('b', 2))),
  theme: 'neon',
  future: 1,
  chart: { ...DEFAULT_STATE.chart, glow: true },
  lines: { KO: [{ ...level('a', 1), shadow: 2 }, level('b', 2), { id: 'z', kind: 'spiral', pane: 'price' }] },
})

const readingOf = (raw: Record<string, unknown>) => knownOf(normalizeState(raw))

test('Should keep content newer than it knows through a save that changes nothing', () => {
  const file = newer()
  expect(mergeOver(file, readingOf(file), readingOf(file))).toEqual(file)
})

test('Should change in newer content only what a save changed', () => {
  const file = newer()
  const save = normalizeState({ ...readingOf(file), theme: 'light', chart: { ...DEFAULT_STATE.chart, invert: true } })
  const written = mergeOver(file, readingOf(file), knownOf({ ...save, lines: { KO: [level('b', 3)] } }))
  expect(written).toMatchObject({ theme: 'light', future: 1, chart: { glow: true, invert: true } })
  // The drawing removed goes, newer property and all; the kind it cannot read stays.
  expect((written.lines as Record<string, unknown[]>).KO).toEqual([level('b', 3), { id: 'z', kind: 'spiral', pane: 'price' }])
})

test('Should leave an alert as a save sets it, over one newer content sets in a way it cannot read', () => {
  const file = { ...newer(), lines: { KO: [{ ...level('a', 1), alert: true, alertRepeat: 'weekly' }] } }
  const written = mergeOver(file, readingOf(file), { ...readingOf(file), lines: { KO: [level('a', 1)] } })
  expect(written.lines).toEqual({ KO: [level('a', 1)] })
})

test('Should keep a drawing of an unknown kind when the others of its symbol are removed', () => {
  const file = newer()
  const written = mergeOver(file, readingOf(file), { ...readingOf(file), lines: {} })
  expect(written.lines).toEqual({ KO: [{ id: 'z', kind: 'spiral', pane: 'price' }] })
})

test('Should neither normalise nor limit newer content', () => {
  const base: StateDoc = { holds: STATE_FORMAT, fields: readingOf({}) }
  const theirs: StateDoc = { holds: STATE_FORMAT + 1, fields: { ...readingOf({ watchlists: lists(1) }), watchlists: lists(25), theme: 'neon' } }
  const merged = mergeDocs(base, base, theirs, 'mine')
  expect(merged?.holds).toBe(STATE_FORMAT + 1)
  expect(merged?.fields.theme).toBe('neon')
  expect(merged?.fields.watchlists).toHaveLength(25)
})
