import { isSection, symbolsOf } from '../../shared/listItems'
import { displaySymbol } from '../../shared/symbols'
import type { SymbolMetrics } from '../../shared/symbolMetrics'
import { FLAG_COLORS } from '../../shared/flags'
import type { Earnings, FlagColor, Holding, ListItem, Quote, SortColumn, SymbolInfo, WatchlistSort } from '../../shared/types'
import { holdingGain } from './holdings'

type Value = number | string | null

export type SortExtras = {
  metrics: Record<string, SymbolMetrics>
  earnings: Record<string, Earnings>
  flags?: Record<string, FlagColor>
  holdings?: Record<string, Holding>
}

const NO_EXTRAS: SortExtras = { metrics: {}, earnings: {} }

const ASCENDING_FIRST: SortColumn[] = ['symbol', 'flag', 'earnings', 'level']

const valueOf = (item: SymbolInfo, quote: Quote | undefined, column: SortColumn, extras: SortExtras): Value => {
  const metrics = extras.metrics[item.symbol]
  if (column === 'symbol') return displaySymbol(item.symbol)
  if (column === 'last') return quote?.price ?? null
  if (column === 'change') return quote?.changePercent ?? null
  if (column === 'flag') {
    const flag = extras.flags?.[item.symbol]
    return flag ? FLAG_COLORS.indexOf(flag) : null
  }
  if (column === 'gain' || column === 'gainValue') {
    const holding = extras.holdings?.[item.symbol]
    if (!holding || !quote) return null
    const gain = holdingGain(holding, quote.price)
    return column === 'gain' ? gain.percent : gain.value
  }
  if (column === 'rsi') return metrics?.rsi ?? null
  if (column === 'fromHigh') return metrics?.fromHighPercent ?? null
  if (column === 'relVolume') return metrics?.volumeRatio ?? null
  if (column === 'earnings') return extras.earnings[item.symbol]?.next ?? null
  if (column === 'level') return metrics?.level ? Math.abs(metrics.level.percent) : null
  return quote?.extended?.changePercent ?? null
}

const compare = (a: Value, b: Value, direction: number): number => {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1
  if (typeof a === 'string' || typeof b === 'string') return String(a).localeCompare(String(b)) * direction
  return (a - b) * direction
}

const sortBlock = (block: SymbolInfo[], quotes: Record<string, Quote>, sort: WatchlistSort, extras: SortExtras): SymbolInfo[] => {
  const direction = sort.direction === 'asc' ? 1 : -1
  return [...block].sort((a, b) =>
    compare(valueOf(a, quotes[a.symbol], sort.column, extras), valueOf(b, quotes[b.symbol], sort.column, extras), direction),
  )
}

// Each run of symbols between two sections, arranged on its own with the sections left where they are.
const bySection = (items: ListItem[], arrange: (block: SymbolInfo[]) => SymbolInfo[]): ListItem[] => {
  const out: ListItem[] = []
  let block: SymbolInfo[] = []
  items.forEach((item) => {
    if (!isSection(item)) {
      block.push(item)
      return
    }
    out.push(...arrange(block), item)
    block = []
  })
  return [...out, ...arrange(block)]
}

export const sortItems = (
  items: ListItem[],
  quotes: Record<string, Quote>,
  sort: WatchlistSort | null,
  extras: SortExtras = NO_EXTRAS,
): ListItem[] => (sort ? bySection(items, (block) => sortBlock(block, quotes, sort, extras)) : items)

export const orderOf = (items: ListItem[]): string[] => symbolsOf(items).map((item) => item.symbol)

// The rows of an order taken before, whatever their values are now. Those it does not know go last, as the user has them.
export const inOrder = (items: ListItem[], order: string[]): ListItem[] => {
  const places = new Map(order.map((symbol, place) => [symbol, place]))
  const placeOf = (item: SymbolInfo): number => places.get(item.symbol) ?? order.length
  return bySection(items, (block) => [...block].sort((a, b) => placeOf(a) - placeOf(b)))
}

export const nextSort = (current: WatchlistSort | null, column: SortColumn): WatchlistSort | null => {
  const first = ASCENDING_FIRST.includes(column) ? 'asc' : 'desc'
  if (current?.column !== column) return { column, direction: first }
  return current.direction === first ? { column, direction: first === 'asc' ? 'desc' : 'asc' } : null
}

// A click on the header of the sorted column puts the rows shown back in their places first, and only moves on once they are.
export const sortAfterClick = (
  current: WatchlistSort | null,
  column: SortColumn,
  shown: ListItem[],
  quotes: Record<string, Quote>,
  extras: SortExtras = NO_EXTRAS,
): WatchlistSort | null => {
  if (current?.column === column) {
    const sorted = orderOf(sortItems(shown, quotes, current, extras))
    if (orderOf(shown).some((symbol, place) => symbol !== sorted[place])) return current
  }
  return nextSort(current, column)
}

export type SortData = { quotes: boolean; metrics: boolean; earnings: boolean }

const METRIC_COLUMNS: SortColumn[] = ['rsi', 'fromHigh', 'relVolume', 'level']

export const hasDataFor = (column: SortColumn, loaded: SortData): boolean => {
  if (column === 'symbol' || column === 'flag') return true
  if (column === 'earnings') return loaded.earnings
  return METRIC_COLUMNS.includes(column) ? loaded.metrics : loaded.quotes
}
