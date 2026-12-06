import type { MessageKey } from '../../shared/i18n/translate'
import type { Indicators, SmaConfig } from '../../shared/types'

// The indicators that have a row of their own in the panel. The moving averages are apart: there is a list of them.
export type IndicatorId =
  | 'bollinger'
  | 'levels'
  | 'volumeProfile'
  | 'gaps'
  | 'volume'
  | 'rsi'
  | 'macd'
  | 'patterns'
  | 'divergences'
  | 'earnings'
  | 'dividends'

export type IndicatorGroup = 'price' | 'panes' | 'signals' | 'marks'

export const INDICATOR_GROUPS: { group: IndicatorGroup; label: MessageKey; items: IndicatorId[] }[] = [
  { group: 'price', label: 'indicators.group.price', items: ['bollinger', 'levels', 'volumeProfile', 'gaps'] },
  { group: 'panes', label: 'indicators.group.panes', items: ['volume', 'rsi', 'macd'] },
  { group: 'signals', label: 'indicators.group.signals', items: ['patterns', 'divergences'] },
  { group: 'marks', label: 'indicators.group.marks', items: ['earnings', 'dividends'] },
]

export const INDICATOR_LABELS: Record<IndicatorId, MessageKey> = {
  bollinger: 'studies.bollinger',
  levels: 'studies.levels',
  volumeProfile: 'studies.volumeProfile',
  gaps: 'studies.gaps',
  volume: 'topBar.volume',
  rsi: 'indicators.rsi',
  macd: 'indicators.macd',
  patterns: 'studies.patterns',
  divergences: 'studies.divergences',
  earnings: 'studies.earningsMarks',
  dividends: 'studies.dividendMarks',
}

// What else finds an indicator, apart from its name as it is shown.
export const INDICATOR_ALIASES: Record<IndicatorId, string[]> = {
  bollinger: ['BB', 'bands'],
  levels: ['S/R', 'support', 'resistance'],
  volumeProfile: ['VP'],
  gaps: ['gap'],
  volume: ['Vol'],
  rsi: [],
  macd: [],
  patterns: ['candles'],
  divergences: [],
  earnings: [],
  dividends: [],
}

export const AVERAGE_ALIASES = ['SMA', 'EMA', 'MA', 'moving average', 'average', 'media', 'media móvil', 'medias móviles']

const NO_SETTINGS: IndicatorId[] = ['divergences', 'earnings', 'dividends']

export const hasSettings = (id: IndicatorId): boolean => !NO_SETTINGS.includes(id)

export const isOn = (indicators: Indicators, id: IndicatorId): boolean => {
  switch (id) {
    case 'earnings':
      return indicators.marks.earnings
    case 'dividends':
      return indicators.marks.dividends
    default:
      return indicators[id].visible
  }
}

export const averageName = (item: SmaConfig): string => `${item.kind === 'ema' ? 'EMA' : 'SMA'} ${item.length}`

// Switching one on or off shows it again if it was hidden from the chart.
export const withOn = (indicators: Indicators, id: IndicatorId, on: boolean): Indicators => {
  switch (id) {
    case 'earnings':
      return { ...indicators, marks: { ...indicators.marks, earnings: on } }
    case 'dividends':
      return { ...indicators, marks: { ...indicators.marks, dividends: on } }
    case 'volume':
    case 'rsi':
    case 'bollinger':
    case 'macd':
      return { ...indicators, [id]: { ...indicators[id], visible: on, hidden: false } }
    default:
      return { ...indicators, [id]: { ...indicators[id], visible: on } }
  }
}

export const IDS: IndicatorId[] = INDICATOR_GROUPS.flatMap((entry) => entry.items)

export const activeCount = (indicators: Indicators): number =>
  IDS.filter((id) => isOn(indicators, id)).length + indicators.sma.length

const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

// Whether any of the words holds the query, whatever the case and the accents.
export const matches = (query: string, words: string[]): boolean => {
  const wanted = plain(query.trim())
  return wanted === '' || words.some((word) => plain(word).includes(wanted))
}

// What the legend can hide or remove: four indicators and each moving average.
export type LegendTarget = 'volume' | 'bollinger' | 'rsi' | 'macd' | { average: string }

export const isHidden = (indicators: Indicators, target: LegendTarget): boolean => {
  if (typeof target === 'string') return indicators[target].hidden
  return indicators.sma.some((item) => item.id === target.average && item.hidden === true)
}

export const withHidden = (indicators: Indicators, target: LegendTarget, hidden: boolean): Indicators => {
  if (typeof target === 'string') return { ...indicators, [target]: { ...indicators[target], hidden } }
  return {
    ...indicators,
    sma: indicators.sma.map((item) => {
      if (item.id !== target.average) return item
      const { hidden: _was, ...shown } = item
      return hidden ? { ...shown, hidden: true as const } : shown
    }),
  }
}

export const withoutIndicator = (indicators: Indicators, target: LegendTarget): Indicators =>
  typeof target === 'string'
    ? withOn(indicators, target, false)
    : { ...indicators, sma: indicators.sma.filter((item) => item.id !== target.average) }
