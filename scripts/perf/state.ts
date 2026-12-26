// The settings of the measurements: a list of 100 symbols, with everything that costs something turned on ('full'), or
// with the settings doji starts with ('series').
import { normalizeState } from '../../packages/shared/normalizeState'
import { type AppState, DEFAULT_STATE, type Timeframe } from '../../packages/shared/types'
import { type Market, PERF_ACTIVE, PERF_SYMBOLS, nameOf } from './market'

export const PROFILES = ['full', 'series'] as const
export type Profile = (typeof PROFILES)[number]

const SECTION_EVERY = 20
const HOLDINGS = 20
const DRAWINGS = 20
// The drawings go over the bars doji shows at first.
const DRAWN_BARS = 120

const dayOf = (seconds: number): string => new Date(seconds * 1000).toISOString().slice(0, 10)

// Twenty drawings of seven kinds, at the dates and prices of the last bars of the active symbol, so that they are in sight.
const drawingsOf = (market: Market) => {
  const series = market.series(PERF_ACTIVE)
  const from = series.time.length - DRAWN_BARS
  const at = (i: number) => ({ date: dayOf(series.time[from + i]), value: series.close[from + i] })
  return Array.from({ length: DRAWINGS }, (_, n) => {
    const p1 = at(n * 3)
    const p2 = at(40 + n * 4)
    const base = { id: `perf-${n}`, pane: 'price' as const, pricedAt: dayOf(series.time.at(-1)!) }
    const kind = ['hline', 'trend', 'rect', 'channel', 'vline', 'zone', 'note'][n % 7]
    if (kind === 'hline') return { ...base, kind, value: p1.value, text: `R${n}` }
    if (kind === 'vline') return { ...base, kind, date: p1.date }
    if (kind === 'zone') return { ...base, kind, top: p1.value * 1.01, bottom: p1.value * 0.99 }
    if (kind === 'note') return { ...base, kind, p1, text: `Note ${n}` }
    if (kind === 'channel') return { ...base, kind, p1, p2, offset: p1.value * 0.03 }
    if (kind === 'rect') return { ...base, kind, p1, p2 }
    return { ...base, p1, p2, extendRight: true }
  })
}

const items = PERF_SYMBOLS.flatMap((symbol, i) => [
  ...(i % SECTION_EVERY === 0 ? [{ kind: 'section' as const, id: `s${i}`, title: `Section ${i / SECTION_EVERY + 1}` }] : []),
  { symbol, name: nameOf(symbol), exchange: 'NASDAQ' },
])

const everything = (market: Market): Partial<AppState> => ({
  indicators: {
    volume: { visible: true, hidden: false },
    volumeMa: { visible: true, length: 20 },
    rsi: { visible: true, hidden: false, length: 14, showMa: true },
    sma: [
      { id: 'a', length: 20, color: '#f23645', width: 1 },
      { id: 'b', length: 50, color: '#089981', width: 1 },
      { id: 'c', length: 200, color: '#2962ff', width: 1, kind: 'ema' },
    ],
    bollinger: { visible: true, hidden: false, length: 20, multiplier: 2 },
    macd: { visible: true, hidden: false, fast: 12, slow: 26, signal: 9 },
    volumeProfile: { visible: true, rows: 24 },
    levels: { visible: true, perSide: 3 },
    marks: { earnings: true, dividends: true },
    patterns: { ...DEFAULT_STATE.indicators.patterns, visible: true },
    gaps: { visible: true, minPercent: 1 },
    divergences: { visible: true },
  },
  lines: { [PERF_ACTIVE]: drawingsOf(market) as AppState['lines'][string] },
  holdings: Object.fromEntries(PERF_SYMBOLS.slice(0, HOLDINGS).map((symbol) => [symbol, { quantity: 10, price: 50 }])),
  watchlistColumns: ['rsi', 'fromHigh', 'relVolume', 'level', 'gain'],
  listWidth: 640,
})

export const perfState = (market: Market, profile: Profile, timeframe: Timeframe = 'D'): AppState =>
  normalizeState({
    symbol: PERF_ACTIVE,
    language: 'en',
    timeframe,
    watchlists: [{ id: 'perf', name: 'Perf', items }],
    activeWatchlistId: 'perf',
    ...(profile === 'full' ? everything(market) : {}),
  })
