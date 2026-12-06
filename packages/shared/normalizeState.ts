import { isLanguageChoice } from './i18n/languages'
import { toListIcon } from './listIcon'
import {
  BAND_MAX_MULTIPLIER,
  BAND_MIN_MULTIPLIER,
  LIST_NAME_MAX_LENGTH,
  GAP_MAX_PERCENT,
  GAP_MIN_PERCENT,
  LEVELS_MAX_PER_SIDE,
  LINE_TEXT_MAX_LENGTH,
  MAX_LISTS,
  MIN_LINE_OPACITY,
  NOTE_MAX_LENGTH,
  PROFILE_MAX_ROWS,
  PROFILE_MIN_ROWS,
  MAX_SMAS,
  PALETTE,
  SMA_MAX_LENGTH,
  SMA_MAX_WIDTH,
  SMA_MIN_LENGTH,
  SMA_MIN_WIDTH,
} from './limits'
import { toListWidth } from './listWidth'
import { WATCH_COLUMNS, toWatchColumns } from './watchColumns'
import { toFlags } from './flags'
import { toFilters } from './filters'
import { toHoldings } from './holdings'
import { toIndicatorAlerts } from './indicatorAlerts'
import { toAlertHistory } from './alertHistory'
import {
  type AlertSettings,
  type AppState,
  type ChartSettings,
  DEFAULT_STATE,
  type DrawingKind,
  type Indicators,
  type LineLook,
  type LinePoint,
  type SmaConfig,
  type ListItem,
  type SortColumn,
  type SymbolInfo,
  type ThemeName,
  type WatchlistSort,
  type SymbolList,
  type Timeframe,
  type Drawing,
  type DrawingBase,
} from './types'

type Raw = Record<string, unknown>

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/
const DEFAULT_LINE_COLOR = '#2962FF'
const DEFAULT_LINE_WIDTH = 2
const NEVER_ADJUST = '9999-12-31'
const DEFAULT_LIST_ID = 'default'
const DEFAULT_LIST_NAME = 'Watchlist'

const asRecord = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {}

const asText = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null)

const asDate = (value: unknown): string | null => (typeof value === 'string' && DATE_PATTERN.test(value) ? value : null)

const asFinite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)

const asBoolean = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback)

const asTimeframe = (value: unknown): Timeframe | null => (value === 'D' || value === 'W' || value === 'M' ? value : null)

const notNull = <T>(value: T | null): value is T => value !== null

const toSymbolInfo = (raw: unknown): SymbolInfo | null => {
  const item = asRecord(raw)
  const symbol = asText(item.symbol)
  if (!symbol) return null
  return { symbol, name: asText(item.name) ?? symbol, exchange: asText(item.exchange) ?? '' }
}

const toSection = (item: Raw): ListItem | null => {
  const id = asText(item.id)
  const title = typeof item.title === 'string' ? item.title.trim().slice(0, LIST_NAME_MAX_LENGTH) : ''
  return id && title ? { kind: 'section', id, title } : null
}

const toItem = (raw: unknown): ListItem | null =>
  asRecord(raw).kind === 'section' ? toSection(asRecord(raw)) : toSymbolInfo(raw)

const toItems = (raw: unknown): ListItem[] => {
  const sections = new Set<string>()
  return (Array.isArray(raw) ? raw.map(toItem).filter(notNull) : []).filter(
    (item) => !('kind' in item) || (!sections.has(item.id) && sections.add(item.id)),
  )
}

const toNotes = (raw: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(asRecord(raw))
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].length > 0)
      .map(([symbol, text]) => [symbol, text.slice(0, NOTE_MAX_LENGTH)]),
  )

const defaultLists = (): SymbolList[] =>
  DEFAULT_STATE.watchlists.map((list) => ({ ...list, items: list.items.map((item) => ({ ...item })) }))

const toList = (raw: unknown): SymbolList | null => {
  const list = asRecord(raw)
  const id = asText(list.id)
  if (!id) return null
  const icon = toListIcon(list.icon)
  return {
    id,
    name: asText(typeof list.name === 'string' ? list.name.trim() : null) ?? DEFAULT_LIST_NAME,
    items: toItems(list.items),
    ...(icon ? { icon } : {}),
  }
}

// The lists a state holds of its own: null when reading it would give the default ones instead.
const ownLists = (source: Raw): SymbolList[] | null => {
  const seen = new Set<string>()
  const lists = (Array.isArray(source.watchlists) ? source.watchlists : [])
    .map(toList)
    .filter(notNull)
    .filter((list) => !seen.has(list.id) && seen.add(list.id))
    .slice(0, MAX_LISTS)
  if (lists.length > 0) return lists
  if (Array.isArray(source.watchlist)) return [{ id: DEFAULT_LIST_ID, name: DEFAULT_LIST_NAME, items: toItems(source.watchlist) }]
  return null
}

const toLists = (source: Raw): SymbolList[] => ownLists(source) ?? defaultLists()

export const holdsLists = (raw: unknown): boolean => ownLists(asRecord(raw)) !== null

const toPoint = (raw: unknown): LinePoint | null => {
  const point = asRecord(raw)
  const date = asDate(point.date)
  const value = asFinite(point.value)
  return date !== null && value !== null ? { date, value } : null
}

const toWidth = (value: unknown): number => {
  const width = asFinite(value)
  return width !== null && width >= 1 && width <= 4 ? width : DEFAULT_LINE_WIDTH
}

const toLineStyle = (value: unknown): Pick<DrawingBase, 'lineStyle'> =>
  value === 'dashed' || value === 'dotted' ? { lineStyle: value } : {}

const toOpacity = (value: unknown): Pick<DrawingBase, 'opacity'> => {
  const opacity = asFinite(value)
  return opacity !== null && opacity >= MIN_LINE_OPACITY && opacity < 1 ? { opacity } : {}
}

const POSITION_SIDES = ['long', 'short'] as const

const toAlert = (item: Raw): AlertSettings => {
  if (item.alert !== true) return {}
  const until = asDate(item.alertUntil)
  const firedOn = asDate(item.alertFiredOn)
  return {
    alert: true,
    ...(item.alertRepeat === true ? { alertRepeat: true as const } : {}),
    ...(until ? { alertUntil: until } : {}),
    ...(firedOn ? { alertFiredOn: firedOn } : {}),
  }
}

const positiveOf = (value: unknown, most = Number.POSITIVE_INFINITY): number | null => {
  const number = asFinite(value)
  return number !== null && number > 0 && number <= most ? number : null
}

const toPosition = (item: Raw, base: DrawingBase, p1: LinePoint | null, p2: LinePoint | null): Drawing | null => {
  const side = POSITION_SIDES.find((name) => name === item.side)
  const stop = positiveOf(item.stop)
  const target = positiveOf(item.target)
  const account = positiveOf(item.account)
  const riskPercent = positiveOf(item.riskPercent, 100)
  if (!side || !p1 || !p2 || stop === null || target === null || base.pane !== 'price') return null
  return {
    ...base,
    kind: 'position',
    side,
    p1,
    p2,
    stop,
    target,
    ...toAlert(item),
    ...(account !== null ? { account } : {}),
    ...(riskPercent !== null ? { riskPercent } : {}),
  }
}

const toLineText = (value: unknown): { text?: string } => {
  const text = typeof value === 'string' ? value.trim().slice(0, LINE_TEXT_MAX_LENGTH) : ''
  return text ? { text } : {}
}

const DRAWING_KINDS: DrawingKind[] = ['trend', 'hline', 'channel', 'rect', 'position', 'vline', 'zone', 'note']

const toLook = (raw: unknown, kind: DrawingKind): LineLook | null => {
  const item = asRecord(raw)
  const color = asText(item.color)
  const width = asFinite(item.width)
  if (color === null || !HEX_COLOR.test(color) || width === null || !Number.isInteger(width) || width < 1 || width > 4) return null
  return {
    color,
    width,
    ...toLineStyle(item.lineStyle),
    ...toOpacity(item.opacity),
    ...(kind === 'hline' && item.hidePrice === true ? { hidePrice: true as const } : {}),
  }
}

const toLineLooks = (raw: unknown): AppState['lineLooks'] => {
  const source = asRecord(raw)
  return Object.fromEntries(
    DRAWING_KINDS.flatMap((kind) => {
      const look = toLook(source[kind], kind)
      return look ? [[kind, look]] : []
    }),
  )
}

const toBase = (item: Raw): DrawingBase | null => {
  const id = asText(item.id)
  if (!id || (item.pane !== 'price' && item.pane !== 'rsi')) return null
  return {
    id,
    pane: item.pane,
    timeframe: asTimeframe(item.timeframe) ?? 'D',
    color: asText(item.color) ?? DEFAULT_LINE_COLOR,
    width: toWidth(item.width),
    pricedAt: asDate(item.pricedAt) ?? NEVER_ADJUST,
    ...toLineStyle(item.lineStyle),
    ...toOpacity(item.opacity),
    ...(item.by === 'ai' ? { by: 'ai' as const } : {}),
    ...(item.currency === 'EUR' ? { currency: 'EUR' as const } : {}),
    ...(item.hidden === true ? { hidden: true as const } : {}),
  }
}

const toDrawing = (raw: unknown): Drawing | null => {
  const item = asRecord(raw)
  const base = toBase(item)
  const p1 = toPoint(item.p1)
  const p2 = toPoint(item.p2)
  const value = asFinite(item.value)
  const offset = asFinite(item.offset)
  if (!base) return null
  const alert = toAlert(item)
  const hidePrice = item.hidePrice === true ? { hidePrice: true as const } : {}
  const text = toLineText(item.text)
  if (item.kind === 'hline') {
    const from = asDate(item.from)
    return value === null ? null : { ...base, kind: 'hline', value, ...alert, ...hidePrice, ...text, ...(from ? { from } : {}) }
  }
  if (item.kind === 'vline') {
    const date = asDate(item.date)
    return date ? { ...base, kind: 'vline', date, ...text } : null
  }
  if (item.kind === 'zone') {
    const top = asFinite(item.top)
    const bottom = asFinite(item.bottom)
    return top === null || bottom === null ? null : { ...base, kind: 'zone', top: Math.max(top, bottom), bottom: Math.min(top, bottom), ...text }
  }
  if (item.kind === 'note') return p1 && text.text ? { ...base, kind: 'note', p1, text: text.text } : null
  if (item.kind === 'position') return toPosition(item, base, p1, p2)
  if (!p1 || !p2) return null
  if (item.kind === 'channel') return offset === null ? null : { ...base, kind: 'channel', p1, p2, offset }
  if (item.kind === 'rect') return { ...base, kind: 'rect', p1, p2 }
  if (item.kind !== undefined && item.kind !== 'trend') return null
  return { ...base, p1, p2, extendRight: asBoolean(item.extendRight, false), ...alert, ...text, ...(item.arrow === true ? { arrow: true as const } : {}) }
}

const toLines = (raw: unknown): Record<string, Drawing[]> =>
  Object.fromEntries(
    Object.entries(asRecord(raw))
      .map(([symbol, list]): [string, Drawing[]] => [
        symbol,
        Array.isArray(list) ? list.map(toDrawing).filter(notNull) : [],
      ])
      .filter(([, list]) => list.length > 0),
  )

const toRsiLength = (value: unknown): number => {
  const length = asFinite(value)
  return length !== null && Number.isInteger(length) && length >= 2 && length <= 100
    ? length
    : DEFAULT_STATE.indicators.rsi.length
}

const toSma = (raw: unknown): SmaConfig | null => {
  const item = asRecord(raw)
  const id = asText(item.id)
  const length = asFinite(item.length)
  if (!id || length === null || !Number.isInteger(length) || length < SMA_MIN_LENGTH || length > SMA_MAX_LENGTH) {
    return null
  }
  const color = asText(item.color)
  const width = asFinite(item.width)
  return {
    id,
    length,
    color: color !== null && HEX_COLOR.test(color) ? color : PALETTE[0],
    width: width !== null && Number.isInteger(width) && width >= SMA_MIN_WIDTH && width <= SMA_MAX_WIDTH ? width : SMA_MIN_WIDTH,
    ...(item.kind === 'ema' ? { kind: 'ema' as const } : {}),
    ...(item.hidden === true ? { hidden: true as const } : {}),
  }
}

const toLength = (value: unknown, fallback: number): number => {
  const length = asFinite(value)
  return length !== null && Number.isInteger(length) && length >= SMA_MIN_LENGTH && length <= SMA_MAX_LENGTH
    ? length
    : fallback
}

const toMultiplier = (value: unknown, fallback: number): number => {
  const multiplier = asFinite(value)
  return multiplier !== null && multiplier >= BAND_MIN_MULTIPLIER && multiplier <= BAND_MAX_MULTIPLIER ? multiplier : fallback
}

const toIndicators = (raw: unknown): Indicators => {
  const indicators = asRecord(raw)
  const volume = asRecord(indicators.volume)
  const rsi = asRecord(indicators.rsi)
  const volumeMa = asRecord(indicators.volumeMa)
  const bollinger = asRecord(indicators.bollinger)
  const macd = asRecord(indicators.macd)
  const profile = asRecord(indicators.volumeProfile)
  const rows = asFinite(profile.rows)
  const levels = asRecord(indicators.levels)
  const perSide = asFinite(levels.perSide)
  const marks = asRecord(indicators.marks)
  const patterns = asRecord(indicators.patterns)
  const gaps = asRecord(indicators.gaps)
  const gapMinimum = asFinite(gaps.minPercent)
  const defaults = DEFAULT_STATE.indicators
  return {
    volume: { visible: asBoolean(volume.visible, defaults.volume.visible), hidden: asBoolean(volume.hidden, false) },
    volumeMa: {
      visible: asBoolean(volumeMa.visible, defaults.volumeMa.visible),
      length: toLength(volumeMa.length, defaults.volumeMa.length),
    },
    rsi: {
      visible: asBoolean(rsi.visible, DEFAULT_STATE.indicators.rsi.visible),
      hidden: asBoolean(rsi.hidden, false),
      length: toRsiLength(rsi.length),
      showMa: asBoolean(rsi.showMa, DEFAULT_STATE.indicators.rsi.showMa),
    },
    sma: Array.isArray(indicators.sma) ? indicators.sma.map(toSma).filter(notNull).slice(0, MAX_SMAS) : [],
    bollinger: {
      visible: asBoolean(bollinger.visible, defaults.bollinger.visible),
      hidden: asBoolean(bollinger.hidden, false),
      length: toLength(bollinger.length, defaults.bollinger.length),
      multiplier: toMultiplier(bollinger.multiplier, defaults.bollinger.multiplier),
    },
    macd: {
      visible: asBoolean(macd.visible, defaults.macd.visible),
      hidden: asBoolean(macd.hidden, false),
      fast: toLength(macd.fast, defaults.macd.fast),
      slow: toLength(macd.slow, defaults.macd.slow),
      signal: toLength(macd.signal, defaults.macd.signal),
    },
    volumeProfile: {
      visible: asBoolean(profile.visible, defaults.volumeProfile.visible),
      rows:
        rows !== null && Number.isInteger(rows) && rows >= PROFILE_MIN_ROWS && rows <= PROFILE_MAX_ROWS
          ? rows
          : defaults.volumeProfile.rows,
    },
    levels: {
      visible: asBoolean(levels.visible, defaults.levels.visible),
      perSide:
        perSide !== null && Number.isInteger(perSide) && perSide >= 1 && perSide <= LEVELS_MAX_PER_SIDE
          ? perSide
          : defaults.levels.perSide,
    },
    marks: {
      earnings: asBoolean(marks.earnings, defaults.marks.earnings),
      dividends: asBoolean(marks.dividends, defaults.marks.dividends),
    },
    patterns: {
      visible: asBoolean(patterns.visible, defaults.patterns.visible),
      kinds: Array.isArray(patterns.kinds) ? defaults.patterns.kinds.filter((kind) => (patterns.kinds as unknown[]).includes(kind)) : defaults.patterns.kinds,
    },
    divergences: { visible: asBoolean(asRecord(indicators.divergences).visible, defaults.divergences.visible) },
    gaps: {
      visible: asBoolean(gaps.visible, defaults.gaps.visible),
      minPercent: gapMinimum !== null && gapMinimum >= GAP_MIN_PERCENT && gapMinimum <= GAP_MAX_PERCENT ? gapMinimum : defaults.gaps.minPercent,
    },
  }
}

const CHART_TYPES: ChartSettings['type'][] = ['candles', 'bars', 'line', 'area', 'baseline']
const SCALE_MODES: ChartSettings['scale'][] = ['normal', 'log', 'percent', 'indexed']
const CURSOR_MODES: ChartSettings['cursor'][] = ['normal', 'magnet', 'magnetOhlc']

const oneOf = <T extends string>(options: T[], value: unknown, fallback: T): T =>
  options.find((option) => option === value) ?? fallback

const toChart = (raw: unknown): ChartSettings => {
  const chart = asRecord(raw)
  return {
    type: oneOf(CHART_TYPES, chart.type, DEFAULT_STATE.chart.type),
    scale: oneOf(SCALE_MODES, chart.scale, DEFAULT_STATE.chart.scale),
    invert: asBoolean(chart.invert, DEFAULT_STATE.chart.invert),
    cursor: oneOf(CURSOR_MODES, chart.cursor, DEFAULT_STATE.chart.cursor),
    currency: chart.currency === 'EUR' ? 'EUR' : 'original',
  }
}

const SORT_COLUMNS: SortColumn[] = ['symbol', 'last', 'change', 'ext', 'flag', ...WATCH_COLUMNS]

const toSort = (raw: unknown): WatchlistSort | null => {
  const sort = asRecord(raw)
  const column = SORT_COLUMNS.find((option) => option === sort.column)
  if (!column || (sort.direction !== 'asc' && sort.direction !== 'desc')) return null
  return { column, direction: sort.direction }
}

const THEMES: ThemeName[] = ['doji', 'midnight', 'light', 'dracula', 'catppuccin', 'oneDarkPro', 'tokyoNight', 'gruvbox', 'nord', 'solarized']

export const FORMER_THEMES = new Map<string, ThemeName>([['dark', 'midnight']])

const toTheme = (raw: unknown): ThemeName => {
  const name = typeof raw === 'string' ? raw : ''
  return THEMES.find((theme) => theme === name) ?? FORMER_THEMES.get(name) ?? DEFAULT_STATE.theme
}

export const normalizeState = (raw: unknown): AppState => {
  const source = asRecord(raw)
  const watchlists = toLists(source)
  const activeId = asText(source.activeWatchlistId)
  const rev = asFinite(source.rev)
  const columns = toWatchColumns(source.watchlistColumns)
  const filters = toFilters(source.filters)
  const activeFilterId = asText(source.activeFilterId)
  return {
    version: 1,
    rev: rev !== null && Number.isInteger(rev) && rev >= 1 ? rev : 1,
    theme: toTheme(source.theme),
    language: isLanguageChoice(source.language) ? source.language : DEFAULT_STATE.language,
    symbol: asText(source.symbol) ?? DEFAULT_STATE.symbol,
    timeframe: asTimeframe(source.timeframe) ?? DEFAULT_STATE.timeframe,
    watchlists,
    activeWatchlistId: watchlists.some((list) => list.id === activeId) ? (activeId as string) : watchlists[0].id,
    indicators: toIndicators(source.indicators),
    chart: toChart(source.chart),
    listWidth: toListWidth(source.listWidth, columns.length),
    lines: toLines(source.lines),
    notes: toNotes(source.notes),
    secondChart: asTimeframe(source.secondChart),
    watchlistSort: toSort(source.watchlistSort),
    watchlistColumns: columns,
    flags: toFlags(source.flags),
    onlyFlagged: source.onlyFlagged === true,
    filters,
    activeFilterId: filters.some((filter) => filter.id === activeFilterId) ? activeFilterId : null,
    holdings: toHoldings(source.holdings),
    shareHoldings: source.shareHoldings === true,
    indicatorAlerts: toIndicatorAlerts(source.indicatorAlerts),
    drawingsHidden: source.drawingsHidden === true,
    drawingsLocked: source.drawingsLocked === true,
    lineLooks: toLineLooks(source.lineLooks),
    earningsBadge: source.earningsBadge === true,
    alertHistory: toAlertHistory(source.alertHistory),
    listHidden: source.listHidden === true,
  }
}
