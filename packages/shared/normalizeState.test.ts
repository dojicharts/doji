import { expect, test } from 'vitest'
import { holdsLists, normalizeState } from './normalizeState'
import { DEFAULT_STATE, type TrendLine } from './types'

const validLine: TrendLine = {
  id: 'a',
  pane: 'price',
  timeframe: 'D',
  p1: { date: '2026-11-02', value: 200 },
  p2: { date: '2026-11-20', value: 230 },
  color: '#F23645',
  width: 3,
  extendRight: true,
  pricedAt: '2026-11-21',
}

test('Should keep the valid parts of an older or partial state', () => {
  const out = normalizeState({
    theme: 'light',
    watchlist: [{ symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' }, { name: 'sin símbolo' }],
    timeframe: 'X',
  })
  expect(out.theme).toBe('light')
  expect(out.watchlists).toEqual([{ id: 'default', name: 'Watchlist', items: [{ symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' }] }])
  expect(out.activeWatchlistId).toBe('default')
  expect(out.timeframe).toBe('D')
  expect(out.symbol).toBe('AAPL')
  expect(out.indicators).toEqual(DEFAULT_STATE.indicators)
  expect(out.lines).toEqual({})
})

test('Should keep an empty watchlist the user left empty', () => {
  expect(normalizeState({ watchlist: [] }).watchlists).toEqual([{ id: 'default', name: 'Watchlist', items: [] }])
})

const ko = { symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' }

test('Should keep several lists and the active one', () => {
  const watchlists = [
    { id: 'a', name: 'Tecnología', items: [] },
    { id: 'b', name: 'Consumo', items: [ko] },
  ]
  const out = normalizeState({ watchlists, activeWatchlistId: 'b' })
  expect(out.watchlists).toEqual(watchlists)
  expect(out.activeWatchlistId).toBe('b')
})

test('Should prefer the lists over the single list of an older state', () => {
  const out = normalizeState({ watchlist: [ko], watchlists: [{ id: 'a', name: 'Mía', items: [] }] })
  expect(out.watchlists).toEqual([{ id: 'a', name: 'Mía', items: [] }])
})

test('Should activate the first list when the active one does not exist', () => {
  const out = normalizeState({ watchlists: [{ id: 'a', name: 'Una', items: [] }], activeWatchlistId: 'zzz' })
  expect(out.activeWatchlistId).toBe('a')
})

test('Should drop lists without id, repeated ids and symbols without ticker', () => {
  const out = normalizeState({
    watchlists: [
      { name: 'sin id', items: [] },
      { id: 'a', items: [ko, { name: 'sin símbolo' }] },
      { id: 'a', name: 'repetida', items: [] },
      { id: 'b', name: '   ', items: 'no es una lista' },
      'basura',
    ],
  })
  expect(out.watchlists).toEqual([
    { id: 'a', name: 'Watchlist', items: [ko] },
    { id: 'b', name: 'Watchlist', items: [] },
  ])
})

test('Should fall back to the default list when no list is usable', () => {
  expect(normalizeState({ watchlists: [] }).watchlists).toEqual(DEFAULT_STATE.watchlists)
  expect(normalizeState({ watchlists: [{ name: 'sin id' }] }).watchlists).toEqual(DEFAULT_STATE.watchlists)
})

test.each([
  ['nothing', null],
  ['a list', []],
  ['an empty object', {}],
  ['no list at all', { watchlists: [] }],
  ['only a list without an id', { watchlists: [{ id: '' }] }],
  ['lists that are no array', { watchlists: {} }],
])('Should say that %s holds no lists, as reading it would give the default ones', (_name, raw) => {
  expect(holdsLists(raw)).toBe(false)
  expect(normalizeState(raw).watchlists).toEqual(DEFAULT_STATE.watchlists)
})

test.each([
  ['one list with an id', { watchlists: [{ id: 'a' }] }],
  ['the single list of an older state, even empty', { watchlist: [] }],
  ['no usable list but the single one of an older state', { watchlists: [], watchlist: [] }],
])('Should say that a state with %s holds lists', (_name, raw) => {
  expect(holdsLists(raw)).toBe(true)
})

test('Should keep at most twenty lists', () => {
  const many = Array.from({ length: 25 }, (_, index) => ({ id: `l${index}`, name: `List ${index}`, items: [] }))
  expect(normalizeState({ watchlists: many }).watchlists).toHaveLength(20)
})

test('Should fill in missing indicator settings one by one', () => {
  const out = normalizeState({ indicators: { rsi: { length: 21, visible: 'yes' }, volume: { visible: false } } })
  expect(out.indicators).toEqual({
    ...DEFAULT_STATE.indicators,
    volume: { visible: false, hidden: false },
    rsi: { visible: true, hidden: false, length: 21, showMa: true },
  })
})

test('Should reject an RSI length outside 2 to 100', () => {
  expect(normalizeState({ indicators: { rsi: { length: 500 } } }).indicators.rsi.length).toBe(14)
  expect(normalizeState({ indicators: { rsi: { length: 2.5 } } }).indicators.rsi.length).toBe(14)
})

test('Should keep valid moving averages and drop malformed ones', () => {
  const good = { id: 'a', length: 20, color: '#FF9800', width: 3 }
  const out = normalizeState({
    indicators: {
      sma: [good, { id: 'b', length: 0, color: '#000000' }, { length: 50, color: '#000000' }, 'x', { id: 'c', length: 50.5, color: '#000000' }, { id: 'd', length: 501, color: '#000000' }],
    },
  })
  expect(out.indicators.sma).toEqual([good])
})

test('Should give a moving average without colour the default one', () => {
  expect(normalizeState({ indicators: { sma: [{ id: 'a', length: 50 }] } }).indicators.sma).toEqual([
    { id: 'a', length: 50, color: '#FF9800', width: 1 },
  ])
})

test('Should fall back to the default colour and width when they are not usable', () => {
  const out = normalizeState({
    indicators: {
      sma: [
        { id: 'a', length: 50, color: 'rojo', width: 9 },
        { id: 'b', length: 20, color: '#abcdef', width: 2.5 },
      ],
    },
  })
  expect(out.indicators.sma).toEqual([
    { id: 'a', length: 50, color: '#FF9800', width: 1 },
    { id: 'b', length: 20, color: '#abcdef', width: 1 },
  ])
})

test('Should have no moving averages in a state saved before they existed', () => {
  const out = normalizeState({ indicators: { volume: { visible: true }, rsi: { visible: true, length: 14, showMa: true } } })
  expect(out.indicators.sma).toEqual([])
})

test('Should keep at most six moving averages', () => {
  const many = Array.from({ length: 9 }, (_, index) => ({ id: `s${index}`, length: 10 + index, color: '#FF9800' }))
  expect(normalizeState({ indicators: { sma: many } }).indicators.sma.map((item) => item.id)).toEqual(['s0', 's1', 's2', 's3', 's4', 's5'])
})

test('Should drop malformed lines but keep good ones', () => {
  const out = normalizeState({
    lines: {
      AAPL: [validLine, { id: 'x' }, { ...validLine, id: 'b', p2: { date: 'ayer', value: 1 } }],
      MSFT: [{ id: 'y', pane: 'price' }],
      KO: 'no es una lista',
    },
  })
  expect(out.lines).toEqual({ AAPL: [validLine] })
})

test('Should complete a line that only lacks its style', () => {
  const { color, width, extendRight, pricedAt, timeframe, ...bare } = validLine
  const out = normalizeState({ lines: { AAPL: [bare] } })
  expect(out.lines.AAPL[0]).toEqual({
    ...bare,
    timeframe: 'D',
    color: '#2962FF',
    width: 2,
    extendRight: false,
    pricedAt: '9999-12-31',
  })
  expect([color, width, extendRight, pricedAt, timeframe]).toHaveLength(5)
})

test('Should return the defaults for non-object input', () => {
  expect(normalizeState(null)).toEqual(DEFAULT_STATE)
  expect(normalizeState('texto')).toEqual(DEFAULT_STATE)
  expect(normalizeState([1, 2])).toEqual(DEFAULT_STATE)
})

test('Should keep valid chart settings and default the rest one by one', () => {
  expect(normalizeState({}).chart).toEqual({ type: 'candles', scale: 'normal', invert: false, cursor: 'normal', currency: 'original' })
  expect(normalizeState({ chart: { type: 'area', scale: 'percent', invert: true, cursor: 'magnetOhlc' } }).chart).toEqual({
    type: 'area',
    scale: 'percent',
    invert: true,
    cursor: 'magnetOhlc',
    currency: 'original',
  })
  expect(normalizeState({ chart: { type: 'tarta', scale: 'log', invert: 'sí', cursor: 7 } }).chart).toEqual({
    type: 'candles',
    scale: 'log',
    invert: false,
    cursor: 'normal',
    currency: 'original',
  })
})

test('Should read a revision of at least one', () => {
  expect(normalizeState({ rev: 7 }).rev).toBe(7)
  expect(normalizeState({ rev: 0 }).rev).toBe(1)
  expect(normalizeState({ rev: 'x' }).rev).toBe(1)
  expect(normalizeState({ rev: 2.5 }).rev).toBe(1)
})

test('Should keep a usable list width and repair the rest', () => {
  expect(normalizeState({ listWidth: 400 }).listWidth).toBe(400)
  expect(normalizeState({ listWidth: 300.6 }).listWidth).toBe(301)
  expect(normalizeState({ listWidth: 100 }).listWidth).toBe(220)
  expect(normalizeState({ listWidth: 5000 }).listWidth).toBe(640)
  expect(normalizeState({ listWidth: 'ancha' }).listWidth).toBe(DEFAULT_STATE.listWidth)
  expect(normalizeState({}).listWidth).toBe(400)
})

test('Should accept the monthly timeframe for the chart and for lines', () => {
  const out = normalizeState({ timeframe: 'M', lines: { KO: [{ ...validLine, timeframe: 'M' }] } })
  expect(out.timeframe).toBe('M')
  expect(out.lines.KO[0].timeframe).toBe('M')
  expect(normalizeState({ timeframe: 'Y' }).timeframe).toBe(DEFAULT_STATE.timeframe)
})

const hline = {
  kind: 'hline',
  id: 'h',
  pane: 'price',
  timeframe: 'D',
  value: 210.5,
  color: '#F23645',
  width: 3,
  pricedAt: '2026-11-21',
}

const channel = {
  kind: 'channel',
  id: 'c',
  pane: 'price',
  timeframe: 'W',
  p1: { date: '2026-11-02', value: 200 },
  p2: { date: '2026-11-20', value: 230 },
  offset: -12.5,
  color: '#F23645',
  width: 3,
  pricedAt: '2026-11-21',
}

const rect = {
  kind: 'rect',
  id: 'r',
  pane: 'rsi',
  timeframe: 'D',
  p1: { date: '2026-11-02', value: 30 },
  p2: { date: '2026-11-20', value: 45 },
  color: '#F23645',
  width: 3,
  pricedAt: '2026-11-21',
}

test('Should keep horizontal lines, channels and rectangles next to trend lines', () => {
  const out = normalizeState({ lines: { KO: [validLine, hline, channel, rect] } })
  expect(out.lines.KO).toEqual([validLine, hline, channel, rect])
})

test('Should drop the new drawings that lack what they need', () => {
  const broken = [
    { ...hline, value: 'alto' },
    { ...hline, id: '' },
    { ...channel, offset: undefined },
    { ...channel, p2: { date: 'ayer', value: 1 } },
    { ...rect, p1: undefined },
    { ...rect, pane: 'volumen' },
    { ...validLine, kind: 'circle' },
  ]
  expect(normalizeState({ lines: { KO: [...broken, hline] } }).lines.KO).toEqual([hline])
})

test('Should complete the style of the new drawings like it does for lines', () => {
  const bare = { kind: 'hline', id: 'h', pane: 'price', value: 10 }
  expect(normalizeState({ lines: { KO: [bare] } }).lines.KO).toEqual([
    { kind: 'hline', id: 'h', pane: 'price', timeframe: 'D', value: 10, color: '#2962FF', width: 2, pricedAt: '9999-12-31' },
  ])
})

test('Should keep the dash, the opacity and the hidden price of a line', () => {
  const styled = { ...hline, lineStyle: 'dashed', opacity: 0.45, hidePrice: true }
  const dotted = { ...rect, lineStyle: 'dotted', opacity: 0.8 }
  expect(normalizeState({ lines: { KO: [styled, dotted] } }).lines.KO).toEqual([styled, dotted])
})

test('Should leave a line solid, fully opaque and with its price when those settings cannot be read', () => {
  const odd = { ...hline, lineStyle: 'wavy', opacity: 7, hidePrice: 'yes' }
  const faint = { ...hline, id: 'f', opacity: 0 }
  const plain = { ...hline, id: 'p', lineStyle: 'solid', opacity: 1, hidePrice: false }
  const onTrend = { ...validLine, hidePrice: true }
  expect(normalizeState({ lines: { KO: [odd, faint, plain, onTrend] } }).lines.KO).toEqual([
    hline,
    { ...hline, id: 'f' },
    { ...hline, id: 'p' },
    validLine,
  ])
})

test('Should keep a trend line that says it is one, without the mark', () => {
  expect(normalizeState({ lines: { KO: [{ ...validLine, kind: 'trend' }] } }).lines.KO).toEqual([validLine])
})

test('Should keep the sections of a list between its symbols', () => {
  const items = [
    { kind: 'section', id: 's1', title: 'En cartera' },
    { symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' },
    { kind: 'section', id: 's2', title: 'Vigilando' },
  ]
  const out = normalizeState({ watchlists: [{ id: 'a', name: 'Mía', items }] })
  expect(out.watchlists[0].items).toEqual(items)
})

test('Should drop sections without id or title and trim the title', () => {
  const items = [
    { kind: 'section', id: '', title: 'Sin id' },
    { kind: 'section', id: 's1', title: '   ' },
    { kind: 'section', id: 's2', title: `  ${'x'.repeat(60)}  ` },
  ]
  const out = normalizeState({ watchlists: [{ id: 'a', name: 'Mía', items }] })
  expect(out.watchlists[0].items).toEqual([{ kind: 'section', id: 's2', title: 'x'.repeat(40) }])
})

test('Should keep the notes of each symbol and drop what is not a note', () => {
  const out = normalizeState({ notes: { KO: 'Comprar por debajo de 60', PEP: '', MSFT: 7, NVDA: 'x'.repeat(6000) } })
  expect(out.notes).toEqual({ KO: 'Comprar por debajo de 60', NVDA: 'x'.repeat(5000) })
  expect(normalizeState({}).notes).toEqual({})
  expect(normalizeState({ notes: ['KO'] }).notes).toEqual({})
})

test('Should give an older state the new indicators switched off with their usual settings', () => {
  const out = normalizeState({ indicators: { volume: { visible: true } } })
  expect(out.indicators.volumeMa).toEqual({ visible: false, length: 20 })
  expect(out.indicators.bollinger).toEqual({ visible: false, hidden: false, length: 20, multiplier: 2 })
  expect(out.indicators.macd).toEqual({ visible: false, hidden: false, fast: 12, slow: 26, signal: 9 })
})

test('Should keep the settings of the new indicators and repair them one by one', () => {
  const out = normalizeState({
    indicators: {
      volumeMa: { visible: true, length: 50 },
      bollinger: { visible: true, length: 0, multiplier: 2.5 },
      macd: { visible: true, fast: 'rápido', slow: 30, signal: 9000 },
    },
  })
  expect(out.indicators.volumeMa).toEqual({ visible: true, length: 50 })
  expect(out.indicators.bollinger).toEqual({ visible: true, hidden: false, length: 20, multiplier: 2.5 })
  expect(out.indicators.macd).toEqual({ visible: true, hidden: false, fast: 12, slow: 30, signal: 9 })
  expect(normalizeState({ indicators: { bollinger: { multiplier: 40 } } }).indicators.bollinger.multiplier).toBe(2)
})

test('Should show every indicator of an older state that knows nothing of hiding', () => {
  const out = normalizeState({ indicators: { volume: { visible: true }, rsi: { visible: true, length: 14, showMa: true }, bollinger: { visible: true }, macd: { visible: true }, sma: [{ id: 'a', length: 20, color: '#FF9800', width: 1 }] } })
  expect([out.indicators.volume, out.indicators.rsi, out.indicators.bollinger, out.indicators.macd].map((item) => item.hidden)).toEqual([false, false, false, false])
  expect(out.indicators.sma[0]).not.toHaveProperty('hidden')
})

test('Should keep an indicator hidden', () => {
  const out = normalizeState({ indicators: { volume: { visible: true, hidden: true }, rsi: { visible: true, hidden: true }, bollinger: { visible: true, hidden: true }, macd: { visible: true, hidden: true } } })
  expect([out.indicators.volume, out.indicators.rsi, out.indicators.bollinger, out.indicators.macd].map((item) => item.hidden)).toEqual([true, true, true, true])
  expect(normalizeState({ indicators: { rsi: { hidden: 'yes' } } }).indicators.rsi.hidden).toBe(false)
})

test('Should keep a hidden average and drop a hidden that is not true', () => {
  const average = { id: 'a', length: 20, color: '#FF9800', width: 1 }
  const out = normalizeState({ indicators: { sma: [{ ...average, hidden: true }, { ...average, id: 'b', hidden: false }, { ...average, id: 'c', hidden: 'yes' }] } }).indicators.sma
  expect(out).toEqual([{ ...average, hidden: true }, { ...average, id: 'b' }, { ...average, id: 'c' }])
})

test('Should tell an exponential moving average from a simple one', () => {
  const sma = [
    { id: 'a', length: 20, color: '#FF9800', width: 1, kind: 'ema' },
    { id: 'b', length: 50, color: '#2962FF', width: 1 },
    { id: 'c', length: 100, color: '#2962FF', width: 1, kind: 'wma' },
  ]
  const out = normalizeState({ indicators: { sma } }).indicators.sma
  expect(out).toEqual([sma[0], sma[1], { id: 'c', length: 100, color: '#2962FF', width: 1 }])
})

test('Should keep the alert of the lines that carry one and nothing else as an alert', () => {
  const armedLine = { ...validLine, alert: true }
  const armedLevel = { ...hline, alert: true }
  const out = normalizeState({
    lines: { KO: [armedLine, armedLevel, { ...validLine, id: 'b', alert: false }, { ...hline, id: 'h2', alert: 'sí' }, { ...rect, alert: true }] },
  })
  expect(out.lines.KO).toEqual([armedLine, armedLevel, { ...validLine, id: 'b' }, { ...hline, id: 'h2' }, rect])
})

test('Should keep the timeframe of a second chart and have none by default', () => {
  expect(normalizeState({}).secondChart).toBeNull()
  expect(normalizeState({ secondChart: 'W' }).secondChart).toBe('W')
  expect(normalizeState({ secondChart: 'M' }).secondChart).toBe('M')
  expect(normalizeState({ secondChart: 'Y' }).secondChart).toBeNull()
  expect(normalizeState({ secondChart: true }).secondChart).toBeNull()
})

test('Should keep only the first of several sections that share an id within a list', () => {
  const items = [
    { kind: 'section', id: 's1', title: 'Primera' },
    { symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' },
    { kind: 'section', id: 's1', title: 'Repetida' },
  ]
  const out = normalizeState({ watchlists: [{ id: 'a', name: 'Una', items }, { id: 'b', name: 'Otra', items: [items[2]] }] })
  expect(out.watchlists[0].items).toEqual([items[0], items[1]])
  expect(out.watchlists[1].items).toEqual([items[2]])
})

test('Should keep how the watchlist is sorted and drop a sort it does not know', () => {
  expect(normalizeState({}).watchlistSort).toBeNull()
  expect(normalizeState({ watchlistSort: { column: 'change', direction: 'desc' } }).watchlistSort).toEqual({ column: 'change', direction: 'desc' })
  expect(normalizeState({ watchlistSort: { column: 'volume', direction: 'desc' } }).watchlistSort).toBeNull()
  expect(normalizeState({ watchlistSort: { column: 'rsi', direction: 'asc' } }).watchlistSort).toEqual({ column: 'rsi', direction: 'asc' })
  expect(normalizeState({ watchlistSort: { column: 'last', direction: 'up' } }).watchlistSort).toBeNull()
})

test('Should keep each known theme and open new configurations with the doji theme', () => {
  expect(normalizeState({ theme: 'doji' }).theme).toBe('doji')
  expect(normalizeState({ theme: 'midnight' }).theme).toBe('midnight')
  expect(normalizeState({ theme: 'light' }).theme).toBe('light')
  ;(['dracula', 'catppuccin', 'oneDarkPro', 'tokyoNight', 'gruvbox', 'nord', 'solarized'] as const).forEach((theme) => expect(normalizeState({ theme }).theme).toBe(theme))
  expect(normalizeState({}).theme).toBe('doji')
  expect(normalizeState({ theme: 'sepia' }).theme).toBe('doji')
})

test('Should keep the look of a configuration saved with the former dark theme', () => {
  expect(normalizeState({ theme: 'dark' }).theme).toBe('midnight')
})

test('Should open with the doji theme a configuration whose theme names a built-in property of objects', () => {
  expect(normalizeState({ theme: 'constructor' }).theme).toBe('doji')
  expect(normalizeState({ theme: '__proto__' }).theme).toBe('doji')
  expect(normalizeState({ theme: 'toString' }).theme).toBe('doji')
})

test('Should keep the icon of a watchlist and drop one that is not valid', () => {
  const lists = normalizeState({
    watchlists: [
      { id: 'a', name: 'Bancos', icon: '🏦', items: [] },
      { id: 'b', name: 'Otra', icon: '   ', items: [] },
      { id: 'c', name: 'Tercera', icon: 42, items: [] },
    ],
  }).watchlists
  expect(lists.map((list) => list.icon)).toEqual(['🏦', undefined, undefined])
  expect('icon' in lists[1]).toBe(false)
})

test('Should keep the look remembered for each kind of drawing and drop what it cannot read', () => {
  const lineLooks = {
    hline: { color: '#FFFFFF', width: 1, lineStyle: 'dashed', opacity: 0.5, hidePrice: true },
    trend: { color: '#F23645', width: 3, hidePrice: true },
    channel: { color: 'blue', width: 9 },
    circle: { color: '#FFFFFF', width: 1 },
  }
  expect(normalizeState({ lineLooks }).lineLooks).toEqual({
    hline: { color: '#FFFFFF', width: 1, lineStyle: 'dashed', opacity: 0.5, hidePrice: true },
    trend: { color: '#F23645', width: 3 },
  })
  expect(normalizeState({}).lineLooks).toEqual({})
})

test('Should keep the text of a line, trimmed and no longer than sixty characters', () => {
  const long = 'x'.repeat(80)
  const out = normalizeState({
    lines: {
      KO: [
        { ...hline, text: '  Soporte semanal  ' },
        { ...hline, id: 'l', text: long },
        { ...hline, id: 'e', text: '   ' },
        { ...validLine, text: 'R1' },
        { ...rect, text: 'caja' },
      ],
    },
  }).lines.KO
  expect(out.map((drawing) => ('text' in drawing ? drawing.text : undefined))).toEqual([
    'Soporte semanal',
    'x'.repeat(60),
    undefined,
    'R1',
    undefined,
  ])
})

test('Should keep the volume profile hidden with twenty-four rows unless the configuration says otherwise', () => {
  expect(normalizeState({}).indicators.volumeProfile).toEqual({ visible: false, rows: 24 })
  expect(normalizeState({ indicators: { volumeProfile: { visible: true, rows: 40 } } }).indicators.volumeProfile).toEqual({
    visible: true,
    rows: 40,
  })
  expect(normalizeState({ indicators: { volumeProfile: { visible: 'sí', rows: 500 } } }).indicators.volumeProfile).toEqual({
    visible: false,
    rows: 24,
  })
})

test('Should show the earnings and dividend marks unless the configuration hides them', () => {
  expect(normalizeState({}).indicators.marks).toEqual({ earnings: true, dividends: true })
  expect(normalizeState({ indicators: { marks: { earnings: false, dividends: false } } }).indicators.marks).toEqual({
    earnings: false,
    dividends: false,
  })
  expect(normalizeState({ indicators: { marks: { earnings: 0, dividends: 'no' } } }).indicators.marks).toEqual({
    earnings: true,
    dividends: true,
  })
})

test('Should keep the support and resistance levels hidden with three per side unless the configuration says otherwise', () => {
  expect(normalizeState({}).indicators.levels).toEqual({ visible: false, perSide: 3 })
  expect(normalizeState({ indicators: { levels: { visible: true, perSide: 5 } } }).indicators.levels).toEqual({ visible: true, perSide: 5 })
  expect(normalizeState({ indicators: { levels: { visible: 1, perSide: 9 } } }).indicators.levels).toEqual({ visible: false, perSide: 3 })
  expect(normalizeState({ indicators: { levels: { visible: true, perSide: 0 } } }).indicators.levels).toEqual({ visible: true, perSide: 3 })
})

test('Should keep the language of the interface, and leave it to the system when it is missing or unknown', () => {
  expect(normalizeState({}).language).toBe('system')
  expect(normalizeState({ language: 'es' }).language).toBe('es')
  expect(normalizeState({ language: 'en' }).language).toBe('en')
  expect(normalizeState({ language: 'system' }).language).toBe('system')
  expect(normalizeState({ language: 'fr' }).language).toBe('system')
  expect(normalizeState({ language: 'ES' }).language).toBe('system')
  expect(normalizeState({ language: 3 }).language).toBe('system')
})

test('Should keep the earnings warning of the watchlist off unless the configuration turned it on', () => {
  expect(normalizeState({}).earningsBadge).toBe(false)
  expect(normalizeState({ earningsBadge: true }).earningsBadge).toBe(true)
  expect(normalizeState({ earningsBadge: 'sí' }).earningsBadge).toBe(false)
})

test('Should keep how an armed alert repeats, until when it lasts and when it last went off', () => {
  const saved = (extra: Record<string, unknown>) =>
    normalizeState({
      lines: {
        KO: [{ id: 'h', kind: 'hline', pane: 'price', timeframe: 'D', color: '#fff', width: 1, value: 60, ...extra }],
      },
    }).lines.KO[0]
  expect(saved({ alert: true, alertRepeat: true, alertUntil: '2026-12-31', alertFiredOn: '2026-11-25' })).toMatchObject({
    alert: true,
    alertRepeat: true,
    alertUntil: '2026-12-31',
    alertFiredOn: '2026-11-25',
  })
  const loose = saved({ alert: true, alertRepeat: 'yes', alertUntil: 'tomorrow', alertFiredOn: 3 })
  expect(['alertRepeat', 'alertUntil', 'alertFiredOn'].filter((key) => key in loose)).toEqual([])
  const off = saved({ alert: false, alertRepeat: true, alertUntil: '2026-12-31' })
  expect(['alert', 'alertRepeat', 'alertUntil'].filter((key) => key in off)).toEqual([])
})

test('Should keep the repeat and the end date of the alerts of trend lines and positions', () => {
  const point = (date: string) => ({ date, value: 1 })
  const state = normalizeState({
    lines: {
      KO: [
        { id: 't', pane: 'price', timeframe: 'D', color: '#fff', width: 1, p1: point('2026-11-02'), p2: point('2026-11-20'), extendRight: true, alert: true, alertRepeat: true },
        { id: 'p', kind: 'position', side: 'long', pane: 'price', timeframe: 'D', color: '#fff', width: 1, p1: point('2026-11-02'), p2: point('2026-11-20'), stop: 1, target: 3, alert: true, alertUntil: '2026-12-01' },
      ],
    },
  })
  expect(state.lines.KO.map((drawing) => ('alertRepeat' in drawing ? 'repeat' : 'alertUntil' in drawing ? drawing.alertUntil : null))).toEqual(['repeat', '2026-12-01'])
})

test('Should keep the watchlist folded only when it was folded', () => {
  expect(normalizeState({}).listHidden).toBe(false)
  expect(normalizeState({ listHidden: true }).listHidden).toBe(true)
  expect(normalizeState({ listHidden: 'yes' }).listHidden).toBe(false)
})

test('Should keep the history of alerts that went off', () => {
  const event = { id: 'e', symbol: 'KO', level: 60, price: 60.2, direction: 'up', at: '2026-11-25T15:00:00.000Z', text: null }
  expect(normalizeState({}).alertHistory).toEqual([])
  expect(normalizeState({ alertHistory: [event, { id: 'bad' }] }).alertHistory).toEqual([event])
})

test.each([
  { visible: false, items: [{ symbol: 'AAPL', name: 'AAPL' }] },
  'whatever',
])('Should ignore the market ticker that a file of an earlier doji still holds', (ticker) => {
  const state = normalizeState({ symbol: 'KO', ticker })
  expect(state.symbol).toBe('KO')
  expect('ticker' in state).toBe(false)
})

const position = {
  kind: 'position',
  id: 'p',
  pane: 'price',
  timeframe: 'D',
  side: 'long',
  p1: { date: '2026-11-02', value: 100 },
  p2: { date: '2026-11-20', value: 100 },
  stop: 95,
  target: 110,
  color: '#2962FF',
  width: 1,
  pricedAt: '2026-11-21',
}

test('Should keep a position with its levels, its alert and its sizing', () => {
  const sized = { ...position, alert: true, account: 10000, riskPercent: 1 }
  expect(normalizeState({ lines: { KO: [position, sized] } }).lines.KO).toEqual([position, sized])
})

test('Should drop a position that lacks its side or its levels, and the sizing it cannot read', () => {
  const broken = [
    { ...position, side: 'sideways' },
    { ...position, stop: 'bajo' },
    { ...position, target: undefined },
    { ...position, p2: undefined },
    { ...position, pane: 'rsi' },
  ]
  const oddSizing = { ...position, id: 'o', account: -5, riskPercent: 400 }
  expect(normalizeState({ lines: { KO: [...broken, oddSizing] } }).lines.KO).toEqual([{ ...position, id: 'o' }])
})

test('Should show no extra columns in the watchlist unless the configuration picks them, in their usual order', () => {
  expect(normalizeState({}).watchlistColumns).toEqual([])
  expect(normalizeState({ watchlistColumns: ['level', 'rsi', 'rsi', 'volume', 7] }).watchlistColumns).toEqual(['rsi', 'level'])
  expect(normalizeState({ watchlistColumns: 'rsi' }).watchlistColumns).toEqual([])
})

test('Should let the watchlist grow wider for each extra column it shows', () => {
  expect(normalizeState({ listWidth: 900 }).listWidth).toBe(640)
  expect(normalizeState({ listWidth: 900, watchlistColumns: ['rsi', 'earnings'] }).listWidth).toBe(768)
})

test('Should keep the flag of each symbol in one of its six colours and drop the rest', () => {
  expect(normalizeState({}).flags).toEqual({})
  expect(normalizeState({ flags: { KO: 'red', PEP: 'pink', MSFT: 3, NVDA: 'purple' } }).flags).toEqual({ KO: 'red', NVDA: 'purple' })
  expect(normalizeState({ flags: ['red'] }).flags).toEqual({})
})

test('Should show every symbol unless the configuration asks for the flagged ones only', () => {
  expect(normalizeState({}).onlyFlagged).toBe(false)
  expect(normalizeState({ onlyFlagged: true }).onlyFlagged).toBe(true)
  expect(normalizeState({ onlyFlagged: 'yes' }).onlyFlagged).toBe(false)
})

test('Should keep the saved filters with their conditions and drop what it cannot read', () => {
  expect(normalizeState({}).filters).toEqual([])
  expect(normalizeState({}).activeFilterId).toBeNull()
  const out = normalizeState({
    filters: [
      {
        id: 'f1',
        name: '  Sobrevendidas  ',
        scope: 'all',
        conditions: [
          { field: 'rsi', op: 'below', value: 30 },
          { field: 'price', op: 'below', value: 30 },
          { field: 'vsSma200', op: 'above', value: '0' },
          { field: 'vsSma200', op: 'above', value: 0 },
        ],
      },
      { id: 'f2', name: 'Vacío', scope: 'list', conditions: [{ field: 'rsi', op: 'near', value: 1 }] },
      { id: 'f3', name: '', scope: 'list', conditions: [{ field: 'rsi', op: 'below', value: 1 }] },
      { id: 'f4', name: 'Lista', scope: 'other', conditions: [{ field: 'change', op: 'above', value: 2 }] },
    ],
    activeFilterId: 'f1',
  })
  expect(out.filters).toEqual([
    {
      id: 'f1',
      name: 'Sobrevendidas',
      scope: 'all',
      conditions: [
        { field: 'rsi', op: 'below', value: 30 },
        { field: 'vsSma200', op: 'above', value: 0 },
      ],
    },
    { id: 'f4', name: 'Lista', scope: 'list', conditions: [{ field: 'change', op: 'above', value: 2 }] },
  ])
  expect(out.activeFilterId).toBe('f1')
  expect(normalizeState({ filters: [], activeFilterId: 'f9' }).activeFilterId).toBeNull()
})

test('Should keep the position of each symbol only with a positive quantity and price', () => {
  expect(normalizeState({}).holdings).toEqual({})
  expect(
    normalizeState({
      holdings: { KO: { quantity: 100, price: 58.2 }, PEP: { quantity: 0, price: 10 }, MSFT: { quantity: 5 }, NVDA: { quantity: 2, price: -1 } },
    }).holdings,
  ).toEqual({ KO: { quantity: 100, price: 58.2 } })
})

test('Should keep the positions away from the AI unless the user shares them', () => {
  expect(normalizeState({}).shareHoldings).toBe(false)
  expect(normalizeState({ shareHoldings: true }).shareHoldings).toBe(true)
  expect(normalizeState({ watchlistColumns: ['gain', 'gainValue'] }).watchlistColumns).toEqual(['gain', 'gainValue'])
})

test('Should keep only the first saved filter of each id', () => {
  const filter = (id: string, name: string) => ({ id, name, scope: 'list', conditions: [{ field: 'rsi', op: 'below', value: 30 }] })
  expect(normalizeState({ filters: [filter('a', 'Uno'), filter('a', 'Dos'), filter('b', 'Tres')] }).filters.map((saved) => saved.name)).toEqual(['Uno', 'Tres'])
})

test('Should remember which drawings the AI made and nothing else in that mark', () => {
  const base = { pane: 'price', timeframe: 'D', color: '#fff', width: 1, value: 10, kind: 'hline' }
  const out = normalizeState({ lines: { KO: [{ ...base, id: 'a', by: 'ai' }, { ...base, id: 'b', by: 'user' }] } })
  expect(out.lines.KO.map((drawing) => drawing.by)).toEqual(['ai', undefined])
})

test('Should show the chart in its own currency unless euros were chosen, and keep the drawings made in euros', () => {
  expect(normalizeState({}).chart.currency).toBe('original')
  expect(normalizeState({ chart: { currency: 'EUR' } }).chart.currency).toBe('EUR')
  expect(normalizeState({ chart: { currency: 'JPY' } }).chart.currency).toBe('original')
  const base = { pane: 'price', timeframe: 'D', color: '#fff', width: 1, value: 10, kind: 'hline' }
  const out = normalizeState({ lines: { KO: [{ ...base, id: 'a', currency: 'EUR' }, { ...base, id: 'b', currency: 'USD' }] } })
  expect(out.lines.KO.map((drawing) => drawing.currency)).toEqual(['EUR', undefined])
})

test('Should keep the indicator alerts of each symbol and drop the ones it cannot read', () => {
  expect(normalizeState({}).indicatorAlerts).toEqual({})
  const out = normalizeState({
    indicatorAlerts: {
      KO: [
        { id: 'r', kind: 'rsi', value: 30, armed: true },
        { id: 'a', kind: 'average', value: 0, averageId: 's1', armed: false },
        { id: 'm', kind: 'move', value: 3, armed: 'yes' },
        { id: 'x', kind: 'volume', value: 3, armed: true },
        { kind: 'rsi', value: 30, armed: true },
        { id: 'n', kind: 'move', value: 'big', armed: true },
      ],
      PEP: [],
    },
  })
  expect(out.indicatorAlerts).toEqual({
    KO: [
      { id: 'r', kind: 'rsi', value: 30, armed: true },
      { id: 'a', kind: 'average', value: 0, averageId: 's1', armed: false },
      { id: 'm', kind: 'move', value: 3, armed: false },
    ],
  })
})

test('Should keep vertical lines, rays, zones, text notes and arrows, and drop them when they lack what makes them', () => {
  const base = { pane: 'price', timeframe: 'D', color: '#fff', width: 1, pricedAt: '2020-01-01' }
  const out = normalizeState({
    lines: {
      KO: [
        { ...base, id: 'v', kind: 'vline', date: '2026-11-20' },
        { ...base, id: 'v2', kind: 'vline' },
        { ...base, id: 'y', kind: 'hline', value: 60, from: '2026-11-02' },
        { ...base, id: 'z', kind: 'zone', top: 62, bottom: 60 },
        { ...base, id: 'z2', kind: 'zone', top: 62 },
        { ...base, id: 'n', kind: 'note', p1: { date: '2026-11-20', value: 61 }, text: 'Earnings' },
        { ...base, id: 'n2', kind: 'note', p1: { date: '2026-11-20', value: 61 }, text: '' },
        { ...base, id: 'a', p1: { date: '2026-11-02', value: 58 }, p2: { date: '2026-11-20', value: 61 }, extendRight: false, arrow: true },
      ],
    },
  })
  expect(out.lines.KO.map((drawing) => drawing.id)).toEqual(['v', 'y', 'z', 'n', 'a'])
  expect(out.lines.KO[1]).toMatchObject({ kind: 'hline', value: 60, from: '2026-11-02' })
  expect(out.lines.KO[2]).toMatchObject({ kind: 'zone', top: 62, bottom: 60 })
  expect(out.lines.KO[3]).toMatchObject({ kind: 'note', text: 'Earnings' })
  expect(out.lines.KO[4]).toMatchObject({ arrow: true })
})

test('Should keep which drawings are hidden and whether all of them are hidden or locked', () => {
  expect(normalizeState({}).drawingsHidden).toBe(false)
  expect(normalizeState({}).drawingsLocked).toBe(false)
  expect(normalizeState({ drawingsHidden: true, drawingsLocked: true })).toMatchObject({ drawingsHidden: true, drawingsLocked: true })
  const base = { pane: 'price', timeframe: 'D', color: '#fff', width: 1, value: 10, kind: 'hline' }
  const out = normalizeState({ lines: { KO: [{ ...base, id: 'a', hidden: true }, { ...base, id: 'b', hidden: 'yes' }] } })
  expect(out.lines.KO.map((drawing) => drawing.hidden)).toEqual([true, undefined])
})

test('Should keep the candle patterns hidden with every kind chosen unless the configuration says otherwise', () => {
  const all = ['doji', 'hammer', 'shootingStar', 'bullishEngulfing', 'bearishEngulfing']
  expect(normalizeState({}).indicators.patterns).toEqual({ visible: false, kinds: all })
  expect(normalizeState({ indicators: { patterns: { visible: true, kinds: ['hammer', 'cup'] } } }).indicators.patterns).toEqual({
    visible: true,
    kinds: ['hammer'],
  })
  expect(normalizeState({ indicators: { patterns: { visible: 'yes' } } }).indicators.patterns).toEqual({ visible: false, kinds: all })
})

test('Should keep the open gaps hidden with a one percent minimum unless the configuration says otherwise', () => {
  expect(normalizeState({}).indicators.gaps).toEqual({ visible: false, minPercent: 1 })
  expect(normalizeState({ indicators: { gaps: { visible: true, minPercent: 2.5 } } }).indicators.gaps).toEqual({ visible: true, minPercent: 2.5 })
  expect(normalizeState({ indicators: { gaps: { visible: true, minPercent: 0 } } }).indicators.gaps).toEqual({ visible: true, minPercent: 1 })
})

test('Should keep the RSI divergences hidden unless the configuration shows them', () => {
  expect(normalizeState({}).indicators.divergences).toEqual({ visible: false })
  expect(normalizeState({ indicators: { divergences: { visible: true } } }).indicators.divergences).toEqual({ visible: true })
})
