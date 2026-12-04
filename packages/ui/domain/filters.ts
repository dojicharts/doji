import type { Translate } from '../../shared/i18n/translate'
import { isSection } from '../../shared/listItems'
import type { SymbolMetrics } from '../../shared/symbolMetrics'
import type { Earnings, FilterCondition, FilterField, ListItem, ListSection, SavedFilter, SymbolInfo, SymbolList } from '../../shared/types'
import { daysUntil } from './earningsCalendar'

export type FilterContext = { metrics: Record<string, SymbolMetrics>; earnings: Record<string, Earnings>; today: string }

const FILTER_FIELD_UNITS: Record<FilterField, string> = {
  change: '%',
  rsi: '',
  fromHigh: '%',
  relVolume: '×',
  level: '%',
  vsSma50: '%',
  vsSma200: '%',
  earningsDays: '',
}

export const filterFieldName = (field: FilterField, t: Translate): string => t(`filter.fields.${field}`)

export const filterOpName = (op: FilterCondition['op'], t: Translate): string => t(`filter.op.${op}`)

export const METRIC_FIELDS: FilterField[] = ['change', 'rsi', 'fromHigh', 'relVolume', 'level', 'vsSma50', 'vsSma200']

const valueOf = (field: FilterField, symbol: string, context: FilterContext): number | null => {
  const metrics = context.metrics[symbol]
  if (field === 'earningsDays') {
    const next = context.earnings[symbol]?.next
    return next ? daysUntil(context.today, next) : null
  }
  if (!metrics) return null
  if (field === 'change') return metrics.changePercent
  if (field === 'rsi') return metrics.rsi
  if (field === 'fromHigh') return metrics.fromHighPercent
  if (field === 'relVolume') return metrics.volumeRatio
  if (field === 'level') return metrics.level ? Math.abs(metrics.level.percent) : null
  if (field === 'vsSma50') return metrics.vsSma50Percent
  return metrics.vsSma200Percent
}

const holds = (condition: FilterCondition, symbol: string, context: FilterContext): boolean => {
  const value = valueOf(condition.field, symbol, context)
  if (value === null) return false
  return condition.op === 'above' ? value > condition.value : value < condition.value
}

export const matchesFilter = (filter: SavedFilter, symbol: string, context: FilterContext): boolean =>
  filter.conditions.every((condition) => holds(condition, symbol, context))

export const filterItems = (items: ListItem[], filter: SavedFilter, context: FilterContext): ListItem[] => {
  const kept: ListItem[] = []
  let section: ListSection | null = null
  items.forEach((item) => {
    if (isSection(item)) {
      section = item
      return
    }
    if (!matchesFilter(filter, item.symbol, context)) return
    if (section) kept.push(section)
    section = null
    kept.push(item)
  })
  return kept
}

export const allSymbols = (lists: SymbolList[]): SymbolInfo[] => {
  const seen = new Map<string, SymbolInfo>()
  lists.forEach((list) =>
    list.items.forEach((item) => {
      if (!isSection(item) && !seen.has(item.symbol)) seen.set(item.symbol, item)
    }),
  )
  return [...seen.values()]
}

export const describeCondition = (condition: FilterCondition, t: Translate): string =>
  `${filterFieldName(condition.field, t)} ${filterOpName(condition.op, t)} ${condition.value}${FILTER_FIELD_UNITS[condition.field]}`

export const describeConditions = (conditions: FilterCondition[], t: Translate): string =>
  conditions.map((condition) => describeCondition(condition, t)).join(t('filter.and'))
