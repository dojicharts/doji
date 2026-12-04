import { expect, test } from 'vitest'
import { normalizeState } from './normalizeState'
import { applyChanges, changesSince, changesSinceAny } from './stateChanges'
import { type AppState, DEFAULT_STATE, type TrendLine } from './types'

const line = (id: string): TrendLine => ({
  id,
  pane: 'price',
  timeframe: 'D',
  p1: { date: '2026-11-18', value: 10 },
  p2: { date: '2026-11-23', value: 12 },
  color: '#2962FF',
  width: 2,
  extendRight: false,
  pricedAt: '2020-08-31',
})

const saved: AppState = { ...DEFAULT_STATE, rev: 7, lines: { AAPL: [line('a')], KO: [line('k')] } }

test('Should list nothing when nothing changed', () => {
  expect(changesSince(saved, { ...saved })).toEqual({})
})

test('Should list only the parts that changed', () => {
  const current: AppState = { ...saved, theme: 'light', symbol: 'KO' }
  expect(changesSince(saved, current)).toEqual({ theme: 'light', symbol: 'KO' })
})

test('Should not list the revision', () => {
  expect(changesSince(saved, { ...saved, rev: 9 })).toEqual({})
})

test('Should list only the symbols whose lines changed', () => {
  const current: AppState = { ...saved, lines: { ...saved.lines, AAPL: [line('a'), line('b')] } }
  expect(changesSince(saved, current)).toEqual({ lines: { AAPL: [line('a'), line('b')] } })
})

test('Should list a symbol that lost its lines as empty', () => {
  const current: AppState = { ...saved, lines: { AAPL: saved.lines.AAPL } }
  expect(changesSince(saved, current)).toEqual({ lines: { KO: [] } })
})

test('Should list the lines of a symbol that had none', () => {
  const current: AppState = { ...saved, lines: { ...saved.lines, MSFT: [line('m')] } }
  expect(changesSince(saved, current)).toEqual({ lines: { MSFT: [line('m')] } })
})

test('Should apply the parts that changed and keep the rest', () => {
  const applied = applyChanges(saved, { theme: 'light', lines: { AAPL: [line('z')] } })
  expect(applied.theme).toBe('light')
  expect(applied.watchlists).toBe(saved.watchlists)
  expect(applied.lines).toEqual({ AAPL: [line('z')], KO: [line('k')] })
})

test('Should drop a symbol whose lines come back empty', () => {
  expect(applyChanges(saved, { lines: { KO: [] } }).lines).toEqual({ AAPL: [line('a')] })
})

test('Should rebuild the current state from the saved one and its changes', () => {
  const current: AppState = {
    ...saved,
    timeframe: 'W',
    activeWatchlistId: 'otra',
    watchlists: [...saved.watchlists, { id: 'otra', name: 'Otra', items: [] }],
    indicators: { ...saved.indicators, volume: { visible: false } },
    chart: { ...saved.chart, invert: true },
    lines: { AAPL: [line('a'), line('b')], MSFT: [line('m')] },
  }
  expect(applyChanges(saved, changesSince(saved, current))).toEqual(current)
})

test('Should list a new list width as a change', () => {
  const saved: AppState = { ...DEFAULT_STATE, listWidth: 320 }
  const current: AppState = { ...saved, listWidth: 410 }
  expect(changesSince(saved, current)).toEqual({ listWidth: 410 })
  expect(applyChanges(saved, { listWidth: 410 }).listWidth).toBe(410)
})

const noted: AppState = { ...DEFAULT_STATE, notes: { AAPL: 'cheap', KO: 'thesis' } }

test('Should list the notes as a change when one is written', () => {
  const saved: AppState = { ...DEFAULT_STATE, notes: {} }
  const current: AppState = { ...saved, notes: { KO: 'tesis' } }
  expect(changesSince(saved, current)).toEqual({ notesBySymbol: { KO: 'tesis' } })
})

test('Should list only the note that changed', () => {
  const current: AppState = { ...noted, notes: { ...noted.notes, KO: 'new thesis' } }
  expect(changesSince(noted, current)).toEqual({ notesBySymbol: { KO: 'new thesis' } })
})

test('Should list a deleted note as empty', () => {
  const current: AppState = { ...noted, notes: { AAPL: 'cheap' } }
  expect(changesSince(noted, current)).toEqual({ notesBySymbol: { KO: '' } })
})

test('Should list the notes changed since any of those states', () => {
  const sent: AppState = { ...noted, notes: { ...noted.notes, MSFT: 'cloud' } }
  const current: AppState = { ...sent, notes: { KO: 'thesis', AAPL: 'dear' } }
  const changes = changesSinceAny([noted, sent], current)
  expect(changes).toEqual({ notesBySymbol: { AAPL: 'dear', MSFT: '' } })
  expect(applyChanges(noted, changes).notes).toEqual(current.notes)
  expect(applyChanges(sent, changes).notes).toEqual(current.notes)
})

test('Should apply the notes that changed, keeping the others and dropping the emptied ones', () => {
  const applied = applyChanges(noted, { notesBySymbol: { KO: '', MSFT: 'cloud' } })
  expect(applied.notes).toEqual({ AAPL: 'cheap', MSFT: 'cloud' })
})

test('Should replace all the notes with those sent whole by a page opened before the update', () => {
  expect(applyChanges(noted, { notes: { MSFT: 'cloud' } }).notes).toEqual({ MSFT: 'cloud' })
  expect(applyChanges(noted, { theme: 'light' }).notes).toBe(noted.notes)
})

test('Should list the second chart as a change when it is opened or closed', () => {
  const saved: AppState = { ...DEFAULT_STATE, secondChart: null }
  expect(changesSince(saved, { ...saved, secondChart: 'W' })).toEqual({ secondChart: 'W' })
  expect(changesSince({ ...saved, secondChart: 'W' }, saved)).toEqual({ secondChart: null })
})

test('Should list a new way of sorting the watchlist as a change', () => {
  const saved: AppState = { ...DEFAULT_STATE, watchlistSort: null }
  expect(changesSince(saved, { ...saved, watchlistSort: { column: 'ext', direction: 'asc' } })).toEqual({
    watchlistSort: { column: 'ext', direction: 'asc' },
  })
})

test('Should list what differs from any of the states the server may hold', () => {
  const sent: AppState = { ...saved, theme: 'light', lines: { ...saved.lines, MSFT: [line('m')] } }
  const current: AppState = { ...sent, theme: saved.theme, symbol: 'KO', lines: { ...saved.lines } }
  const changes = changesSinceAny([saved, sent], current)
  expect(changes).toEqual({ theme: saved.theme, symbol: 'KO', lines: { MSFT: [] } })
  expect(applyChanges(saved, changes)).toEqual(current)
  expect(applyChanges(sent, changes)).toEqual(current)
})

test('Should list the lines changed since any of those states', () => {
  const sent: AppState = { ...saved, lines: { ...saved.lines, KO: [line('x')] } }
  const current: AppState = { ...sent, lines: { ...sent.lines, AAPL: [line('y')] } }
  expect(changesSinceAny([saved, sent], current)).toEqual({ lines: { AAPL: [line('y')], KO: [line('x')] } })
})

test('Should list nothing when none of those states differs', () => {
  expect(changesSinceAny([saved, { ...saved }], saved)).toEqual({})
  expect(changesSinceAny([], saved)).toEqual({})
})

const untouched = normalizeState(null)

// Every setting changed. A new one has to be changed here too, or the first test below says so.
const everything: AppState = {
  version: 1,
  rev: 9,
  theme: 'light',
  language: 'es',
  symbol: 'KO',
  timeframe: 'W',
  watchlists: [{ id: 'banks', name: 'Banks', items: [] }],
  activeWatchlistId: 'banks',
  indicators: { ...untouched.indicators, volume: { visible: false } },
  chart: { ...untouched.chart, invert: true },
  listWidth: untouched.listWidth + 10,
  lines: { AAPL: [line('a')] },
  notes: { KO: 'thesis' },
  secondChart: 'W',
  watchlistSort: { column: 'ext', direction: 'asc' },
  watchlistColumns: ['rsi'],
  flags: { KO: 'red' },
  onlyFlagged: true,
  filters: [{ id: 'cheap', name: 'Cheap', scope: 'all', conditions: [{ field: 'rsi', op: 'below', value: 30 }] }],
  activeFilterId: 'cheap',
  holdings: { KO: { quantity: 2, price: 50 } },
  shareHoldings: true,
  indicatorAlerts: { KO: [{ id: 'i', kind: 'rsi', value: 30, armed: true }] },
  drawingsHidden: true,
  drawingsLocked: true,
  lineLooks: { hline: { color: '#FFFFFF', width: 2 } },
  earningsBadge: true,
  ticker: { visible: false, items: [] },
  alertHistory: [{ id: 'e', symbol: 'KO', level: 60, price: 61, direction: 'up', at: '2026-11-27T10:00:00.000Z', text: null }],
  listHidden: true,
}

test('Should carry every setting that changed, whatever it is', () => {
  const settings = (Object.keys(untouched) as (keyof AppState)[]).filter((key) => key !== 'version')
  for (const key of settings) expect(everything[key], key).not.toEqual(untouched[key])
  expect(applyChanges(untouched, changesSince(untouched, everything))).toEqual({ ...everything, rev: untouched.rev })
})

test('Should give the current settings over any of the states the server may hold', () => {
  const sent: AppState = { ...untouched, rev: 4, holdings: { MSFT: { quantity: 1, price: 400 } }, flags: { MSFT: 'blue' } }
  const changes = changesSinceAny([untouched, sent], everything)
  expect(applyChanges(untouched, changes)).toEqual({ ...everything, rev: untouched.rev })
  expect(applyChanges(sent, changes)).toEqual({ ...everything, rev: sent.rev })
})
