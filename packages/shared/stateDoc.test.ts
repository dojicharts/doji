import { expect, test } from 'vitest'
import { normalizeState } from './normalizeState'
import {
  STATE_FORMAT,
  completeFields,
  docOf,
  driveFileText,
  isWhole,
  knownOf,
  madeOf,
  otherDojiOf,
  sameContent,
  withUnknownFrom,
  withoutStrays,
  writerOf,
} from './stateDoc'
import { richState } from './stateSamples'
import { DEFAULT_STATE } from './types'

test('Should bump STATE_FORMAT when the saved state gains fields', () => {
  const instruction =
    'The saved state changed: bump STATE_FORMAT in packages/shared/stateDoc.ts, describe the new parts in packages/shared/stateShape.ts and update this list. ' +
    'A field added inside any of these counts too: a file stamped with this format is damaged by one doji does not read'
  expect({ format: STATE_FORMAT, fields: Object.keys(DEFAULT_STATE), indicators: Object.keys(DEFAULT_STATE.indicators), chart: Object.keys(DEFAULT_STATE.chart) }, instruction).toEqual({
    format: 1,
    fields: [
      'version', 'rev', 'theme', 'symbol', 'timeframe', 'watchlists', 'activeWatchlistId', 'indicators', 'chart', 'listWidth',
      'lines', 'notes', 'secondChart', 'watchlistSort', 'watchlistColumns', 'flags', 'onlyFlagged', 'filters', 'activeFilterId',
      'holdings', 'shareHoldings', 'indicatorAlerts', 'drawingsHidden', 'drawingsLocked', 'lineLooks', 'earningsBadge', 'ticker',
      'alertHistory', 'listHidden',
    ],
    indicators: ['volume', 'volumeMa', 'rsi', 'sma', 'bollinger', 'macd', 'volumeProfile', 'levels', 'marks', 'patterns', 'gaps', 'divergences'],
    chart: ['type', 'scale', 'invert', 'cursor', 'currency'],
  })
})

// What doji writes to its own file, read back as JSON.
const written = (raw: unknown): Record<string, unknown> =>
  JSON.parse(JSON.stringify({ ...normalizeState(raw), savedOn: '2026-11-29', lineage: 'l', doji: { holds: STATE_FORMAT } })) as Record<string, unknown>

test.each([
  ['the defaults', DEFAULT_STATE],
  ['settings of every kind', richState()],
  ['a title cut in the middle of its spaces', { watchlists: [{ id: 'a', name: 'A', items: [{ kind: 'section', id: 's', title: `${'x'.repeat(39)} yz` }] }] }],
  ['a filter name cut in the middle of its spaces', { filters: [{ id: 'f', name: `${'x'.repeat(39)} yz`, scope: 'all', conditions: [{ field: 'rsi', op: 'below', value: 30 }] }] }],
  ['chart columns listed in any order', { watchlistColumns: ['level', 'rsi'] }],
])('Should read in full what doji writes: %s', (_name, state) => {
  expect(isWhole(written(state))).toBe(true)
  expect(isWhole(written(written(state)))).toBe(true)
})

test('Should read in full the files doji wrote before it signed them', () => {
  const { doji: _stamp, ...unsigned } = written(richState())
  expect(isWhole(unsigned)).toBe(true)
  expect(isWhole({ version: 1, watchlists: [{ id: 'a', name: 'A', items: [] }] })).toBe(true)
  expect(isWhole({ theme: 'dark', watchlist: [{ symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' }] })).toBe(true)
  expect(isWhole({ ...unsigned, future: { anything: true } })).toBe(true)
})

const rich = () => written(richState())

test.each<[string, (file: Record<string, unknown>) => unknown]>([
  ['lines that are no map', (file) => ({ ...file, lines: 'x' })],
  ['a drawing without its price', (file) => ({ ...file, lines: { KO: [{ kind: 'hline', id: 'h', pane: 'price', value: 'sixty' }] } })],
  ['drawings of a symbol that are no list', (file) => ({ ...file, lines: { KO: { kind: 'hline' } } })],
  ['a drawing wider than doji draws', (file) => ({ ...file, lines: { KO: [{ kind: 'hline', id: 'h', pane: 'price', value: 60, width: 99 }] } })],
  ['a note that is no text', (file) => ({ ...file, notes: { KO: 5 } })],
  ['a flag of no colour', (file) => ({ ...file, flags: { KO: 'pink' } })],
  ['a holding without a price', (file) => ({ ...file, holdings: { KO: { quantity: 2 } } })],
  ['a list without an id', (file) => ({ ...file, watchlists: [...(file.watchlists as unknown[]), { name: 'B', items: [] }] })],
  ['a symbol that is no text', (file) => ({ ...file, watchlists: [{ id: 'a', name: 'A', items: [{ symbol: 5 }] }] })],
  ['no watchlist at all', (file) => ({ ...file, watchlists: [] })],
  ['a theme there is not', (file) => ({ ...file, theme: 'neon' })],
  ['a setting with a value of another type', (file) => ({ ...file, shareHoldings: 'yes' })],
  ['an indicator with a length out of range', (file) => ({ ...file, indicators: { ...(file.indicators as object), rsi: { visible: true, length: 5_000, showMa: true } } })],
  ['averages that are no list', (file) => ({ ...file, indicators: { sma: 'x' } })],
  ['a column there is not', (file) => ({ ...file, watchlistColumns: ['rsi', 'beta'] })],
  ['an alert in the history without a time', (file) => ({ ...file, alertHistory: [{ id: 'e', symbol: 'KO' }] })],
  ['no lines, in a file doji signed', ({ lines: _lines, ...file }) => file],
  ['no averages, in a file doji signed', (file) => ({ ...file, indicators: { ...(file.indicators as object), sma: undefined } })],
])('Should tell that part of a file cannot be read: %s', (_name, damage) => {
  expect(isWhole(JSON.parse(JSON.stringify(damage(rich()))))).toBe(false)
})

type Fields = Record<string, unknown>

// The rich file with fields set in one of its records.
const setIn = (record: (file: Fields) => unknown, fields: Fields): Fields => {
  const file = rich()
  Object.assign(record(file) as Fields, fields)
  return file
}

const drawing = (id: string) => (file: Fields) => (file.lines as Record<string, Fields[]>).KO.find((line) => line.id === id)
const firstList = (file: Fields) => (file.watchlists as Fields[])[0]
const average = (file: Fields) => (file.indicators as { sma: Fields[] }).sma[0]
const indicatorAlert = (file: Fields) => (file.indicatorAlerts as Record<string, Fields[]>).KO[0]
const hlineLook = (file: Fields) => (file.lineLooks as Record<string, Fields>).hline
const firstEvent = (file: Fields) => (file.alertHistory as Fields[])[0]

test.each<[string, (file: Fields) => unknown, Fields]>([
  ['an alert written as text', drawing('h'), { alert: 'true' }],
  ['an end date of an alert in another form', drawing('h'), { alertUntil: '31/01/2027' }],
  ['an opacity out of range', drawing('t'), { opacity: 50 }],
  ['a line style there is not', drawing('t'), { lineStyle: 'dash' }],
  ['a label that is no text', drawing('h'), { text: 42 }],
  ['an account size below zero', drawing('p'), { account: -5 }],
  ['an icon of a list that is no text', firstList, { icon: 5 }],
  ['a kind of average there is not', average, { kind: 'EMA' }],
  ['an average of an indicator alert that is no text', indicatorAlert, { averageId: 1 }],
  ['a look of a line with a style there is not', hlineLook, { lineStyle: 'dash' }],
  ['a label of an alert in the history that is no text', firstEvent, { label: 7 }],
  ['a field it does not know inside a setting', drawing('h'), { future: 1 }],
])('Should tell that a signed file holds a value it cannot read: %s', (_name, record, fields) => {
  expect(isWhole(setIn(record, fields))).toBe(false)
})

test.each<[string, (file: Fields) => unknown, Fields]>([
  ['an alert that is off', drawing('t'), { alert: false }],
  ['no end date', drawing('h'), { alertUntil: null }],
  ['an empty label', drawing('v'), { text: '' }],
  ['an empty list', drawing('v'), { future: [] }],
  ['a solid line', drawing('h'), { lineStyle: 'solid' }],
  ['a full opacity', drawing('h'), { opacity: 1 }],
  ['the kind of a trend line', drawing('t'), { kind: 'trend' }],
  ['the kind of a simple average', average, { kind: 'sma' }],
  ['a field it does not know at the top', (file) => file, { future: { a: 1 } }],
])('Should read in full a signed file that says nothing more with %s', (_name, record, fields) => {
  expect(isWhole(setIn(record, fields))).toBe(true)
})

test.each<[string, (file: Fields) => unknown, Fields, boolean]>([
  ['a value it cannot read inside a setting', drawing('h'), { alert: 'true' }, false],
  ['a field it does not know inside a setting', drawing('h'), { future: 1 }, false],
  ['nothing more than an alert that is off', drawing('t'), { alert: false }, true],
])('Should judge an unsigned file as a signed one when it holds %s', (_name, record, fields, whole) => {
  const { doji: _stamp, ...unsigned } = setIn(record, fields)
  expect(isWhole(unsigned)).toBe(whole)
})

test('Should not judge content newer than it knows', () => {
  expect(isWhole({ ...rich(), lines: 'whatever it is by then', doji: { holds: STATE_FORMAT + 1 } })).toBe(true)
})

test('Should keep of a file only what it states, and the fields it does not know', () => {
  const doc = docOf({
    version: 1,
    rev: 9,
    savedOn: '2026-11-29',
    lineage: 'l',
    watchlists: [{ id: 'a', name: 'A', items: [] }],
    indicators: { rsi: { visible: false } },
    chart: { type: 'line' },
    future: { x: 1 },
  })
  expect(doc).toEqual({
    holds: 0,
    fields: { version: 1, watchlists: [{ id: 'a', name: 'A', items: [] }], indicators: { rsi: { visible: false } }, chart: { type: 'line' }, future: { x: 1 } },
  })
})

test('Should read the single list of an old doji as its watchlists', () => {
  const doc = docOf({ watchlist: [{ symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' }] })
  expect(Object.keys(doc.fields)).toEqual(['watchlists'])
  expect(doc.fields.watchlists).toMatchObject([{ items: [{ symbol: 'KO' }] }])
})

test('Should keep newer content as it came', () => {
  const newer = { version: 1, rev: 3, watchlists: 'another shape', doji: { holds: STATE_FORMAT + 1 } }
  expect(docOf(newer)).toEqual({ holds: STATE_FORMAT + 1, fields: { version: 1, watchlists: 'another shape' } })
  expect(docOf(null)).toEqual({ holds: 0, fields: expect.any(Object) })
})

test('Should fill in with the defaults what a doc leaves unsaid', () => {
  const full = completeFields(docOf({ symbol: 'KO', future: 1 }))
  expect(full).toEqual({ ...knownOf(normalizeState({ symbol: 'KO' })), future: 1 })
  const newer = completeFields({ holds: STATE_FORMAT + 1, fields: { theme: 'neon' } })
  expect(newer).toMatchObject({ theme: 'neon', symbol: 'AAPL' })
})

test('Should tell the same settings apart from what is said or left to the defaults', () => {
  expect(sameContent(docOf({ symbol: 'KO' }), docOf(written({ symbol: 'KO' })))).toBe(true)
  expect(sameContent(docOf({ symbol: 'KO' }), docOf({ symbol: 'MSFT' }))).toBe(false)
  expect(sameContent(docOf({ symbol: 'KO', future: { a: 1, b: 2 } }), docOf({ symbol: 'KO', future: { b: 2, a: 1 } }))).toBe(true)
  expect(sameContent(docOf({ symbol: 'KO', future: 1 }), docOf({ symbol: 'KO' }))).toBe(false)
})

test('Should compare newer content as it came, since reading it could drop what differs', () => {
  const newer = (extra: number) => ({ holds: STATE_FORMAT + 1, fields: { symbol: 'KO', chart: { extra } } })
  expect(sameContent(newer(1), newer(1))).toBe(true)
  expect(sameContent(newer(1), newer(2))).toBe(false)
})

test('Should send back to Drive only the unknown fields some copy of Drive held', () => {
  const doc = docOf({ symbol: 'KO', shared: 1, stray: 2 })
  expect(withoutStrays(doc, [docOf({ shared: 0 })]).fields).toEqual({ symbol: 'KO', shared: 1 })
  expect(withoutStrays(doc, []).fields).toEqual({ symbol: 'KO' })
  expect(withUnknownFrom(docOf({ symbol: 'KO', shared: 1 }), docOf({ shared: 0, other: 3, symbol: 'MSFT' })).fields).toEqual({
    symbol: 'KO',
    shared: 1,
    other: 3,
  })
})

test('Should sign the copy for Drive with its writer and the upload it is', () => {
  const made = { by: 'b', seen: new Map([['b', 2], ['a', 7]]), untold: ['before', 'first'], overEarlier: 'a 6' }
  const text = driveFileText(docOf({ symbol: 'KO', rev: 8, lineage: 'l' }), '1.2.3', made)
  const raw = JSON.parse(text) as Record<string, unknown>
  const uploads = { by: 'b', seen: ['b 2', 'a 7'], untold: ['before', 'first'], overEarlier: 'a 6' }
  expect(raw.doji).toEqual({ format: STATE_FORMAT, version: '1.2.3', holds: STATE_FORMAT, ...uploads })
  expect(raw).not.toHaveProperty('rev')
  expect(raw).not.toHaveProperty('lineage')
  expect(raw).toMatchObject({ version: 1, symbol: 'KO', watchlists: DEFAULT_STATE.watchlists })
  expect(isWhole(raw)).toBe(true)
  expect(writerOf(raw)).toEqual({ format: STATE_FORMAT, version: '1.2.3' })
  expect(madeOf(raw)).toEqual(made)
  expect(JSON.parse(driveFileText({ holds: STATE_FORMAT + 2, fields: {} }, '1.2.3', made)).doji).toMatchObject({ holds: STATE_FORMAT + 2 })
  expect([writerOf({}), madeOf({}), madeOf(null)]).toEqual([null, null, null])
})

test.each<[string, Record<string, unknown>]>([
  ['no run', { seen: ['a 1'] }],
  ['no uploads', { by: 'a' }],
  ['a run that is not among the uploads', { by: 'a', seen: ['b 1'] }],
  ['an upload of its run without a number', { by: 'a', seen: ['a', 'b 1'] }],
  ['an upload of its run numbered nothing', { by: 'a', seen: ['a 0'] }],
])('Should not take for an upload a stamp with %s', (_name, doji) => {
  expect(madeOf({ doji })).toBeNull()
})

test('Should read of a stamp only the uploads and the copies it can', () => {
  const doji = { by: 'a', seen: ['a 3', 5, 'b x', 'c 2'], untold: ['h', null, 7, 'i'], overEarlier: 7 }
  expect(madeOf({ doji })).toEqual({ by: 'a', seen: new Map([['a', 3], ['c', 2]]), untold: ['h', 'i'] })
  expect(madeOf({ doji })).not.toHaveProperty('overEarlier')
  expect(madeOf({ doji: { by: 'a', seen: ['a 1'] } })).toEqual({ by: 'a', seen: new Map([['a', 1]]), untold: [] })
})

test.each([
  ['no writer, as the copies of earlier versions', null, 'older'],
  ['the same version', { format: STATE_FORMAT, version: '0.9.0' }, null],
  ['an earlier version', { format: STATE_FORMAT, version: '0.8.12' }, 'older'],
  ['a later version', { format: STATE_FORMAT, version: '0.10.0' }, 'newer'],
  ['a later format', { format: STATE_FORMAT + 1, version: '0.1.0' }, 'newer'],
  ['an earlier format', { format: STATE_FORMAT - 1, version: '2.0.0' }, 'older'],
] as const)('Should compare a writer with this doji: %s', (_name, writer, expected) => {
  expect(otherDojiOf(writer, '0.9.0')).toBe(expected)
})
