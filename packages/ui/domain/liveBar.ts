import { dayInZone } from '../../shared/dates'
import type { Bar, History, Quote } from '../../shared/types'
import { formatPrice } from '../chart/format'

export type LivePrice = {
  symbol: string
  price: number
  time: number
  day: string
  volume: number | null
  high?: number
  low?: number
  source?: string
}

type Trade = { time: number; price: number }

type Range = { high: number; low: number; until: number }

export type SeenTrades = { symbol: string; day: string; trades: Trade[]; older?: Range }

const MAX_SEEN_TRADES = 300

const isSameSymbol = (history: History, trade: LivePrice | Quote): boolean =>
  trade.symbol.toUpperCase() === history.info.symbol.toUpperCase()

// A stream tick may arrive before the first poll identifies the exchange.
const zoneOf = (quote: Quote, history?: History | null): string | undefined =>
  quote.timezone ?? (history && isSameSymbol(history, quote) ? history.timezone : undefined)

export const livePriceOf = (quote: Quote | undefined, history?: History | null): LivePrice | null => {
  if (!quote || quote.time === undefined) return null
  const zone = zoneOf(quote, history)
  if (!zone) return null
  return {
    symbol: quote.symbol,
    price: quote.price,
    time: quote.time,
    day: dayInZone(zone, quote.time),
    volume: quote.volume ?? null,
    ...(quote.source === undefined ? {} : { source: quote.source }),
  }
}

const isNews = (history: History, last: Bar, live: LivePrice): boolean =>
  isSameSymbol(history, live) && live.day === last.time && (history.tradedAt === undefined || live.time > history.tradedAt)

export const confirmsClose = (history: History, live: LivePrice): boolean => {
  const last = history.bars.at(-1)
  if (!last) return false
  if (!isSameSymbol(history, live) || live.day !== last.time) return false
  if (live.time !== history.tradedAt) return isNews(history, last, live)
  // Yahoo can return the same trade as 337.3299865722656 in the bar and 337.33 in the quote.
  return formatPrice(live.price, live.symbol) === formatPrice(last.close, live.symbol)
}

export const withLivePrice = (history: History, live: LivePrice | null): Bar[] => {
  const last = history.bars.at(-1)
  if (!last || !live || !isNews(history, last, live)) return history.bars
  const volume = Math.max(last.volume, live.volume ?? 0)
  const high = Math.max(last.high, live.high ?? live.price)
  const low = Math.min(last.low, live.low ?? live.price)
  if (live.price === last.close && volume === last.volume && high === last.high && low === last.low) return history.bars
  return [...history.bars.slice(0, -1), { ...last, high, low, close: live.price, volume }]
}

const newerTrade = (quote: Quote, history: History) => {
  const last = history.bars.at(-1)
  const { tradedAt } = history
  // The history's trade is Yahoo's, and is not measured against a backup's close.
  if (!last || !isSameSymbol(history, quote) || quote.source !== undefined || history.source !== undefined) return null
  if (tradedAt === undefined || quote.time === undefined || tradedAt <= quote.time) return null
  return { last, tradedAt, quotedAt: quote.time }
}

// The timestamps tell us which price is newer even when we cannot identify the previous close yet.
export const priceWithoutSession = (quote: Quote | undefined, history: History | null): number | undefined => {
  if (!quote || !history || history.stale || zoneOf(quote, history)) return undefined
  return newerTrade(quote, history)?.last.close
}

const tradeOf = (quote: Quote, history: History): { close: number; time: number; today: boolean } | null => {
  const trade = newerTrade(quote, history)
  const zone = zoneOf(quote, history)
  if (!trade || !zone || dayInZone(zone, trade.tradedAt) !== trade.last.time) return null
  return { close: trade.last.close, time: trade.tradedAt, today: dayInZone(zone, trade.quotedAt) === trade.last.time }
}

export const withHistoryTrade = (quote: Quote | undefined, history: History | null): Quote | undefined => {
  const trade = quote && history ? tradeOf(quote, history) : null
  if (!quote || !trade) return quote
  const previousClose = trade.today ? quote.price - quote.change : quote.price
  const change = trade.close - previousClose
  const { volume, ...rest } = quote
  return {
    ...rest,
    price: trade.close,
    change,
    changePercent: previousClose !== 0 ? (change / previousClose) * 100 : 0,
    time: trade.time,
    ...(trade.today && volume !== undefined ? { volume } : {}),
  }
}

export const freshQuotes = (quotes: Record<string, Quote>, history: History | null): Record<string, Quote> => {
  const symbol = history?.info.symbol
  const quote = symbol === undefined ? undefined : quotes[symbol]
  const fresh = withHistoryTrade(quote, history)
  return symbol === undefined || fresh === undefined || fresh === quote ? quotes : { ...quotes, [symbol]: fresh }
}

const sameTrades = (a: Trade[], b: Trade[]): boolean =>
  a.length === b.length && a.every((trade, index) => trade.time === b[index].time && trade.price === b[index].price)

const foldRange = (range: Range | undefined, trades: Trade[]): Range | undefined => {
  if (trades.length === 0) return range
  const prices = trades.map((trade) => trade.price)
  const until = Math.max(...trades.map((trade) => trade.time))
  if (!range) return { high: Math.max(...prices), low: Math.min(...prices), until }
  return { high: Math.max(range.high, ...prices), low: Math.min(range.low, ...prices), until: Math.max(range.until, until) }
}

// Only Yahoo's trades are remembered: a backup's price must leave nothing on the candle once Yahoo is back.
export const seeTrade = (seen: SeenTrades | null, history: History | null, live: LivePrice | null): SeenTrades | null => {
  if (live?.source !== undefined) return seen
  const last = history?.bars.at(-1)
  if (!history || !last || !live || !isSameSymbol(history, live) || live.day !== last.time) return null
  const since = history.tradedAt ?? Number.NEGATIVE_INFINITY
  const same = seen !== null && seen.symbol === live.symbol && seen.day === live.day
  const known = same ? seen.trades : []
  const latest = known.at(-1)
  const repeated = latest !== undefined && latest.time === live.time && latest.price === live.price
  const uncovered = (repeated ? known : [...known, { time: live.time, price: live.price }]).filter((trade) => trade.time > since)
  const dropped = uncovered.slice(0, Math.max(uncovered.length - MAX_SEEN_TRADES, 0))
  const trades = uncovered.slice(dropped.length)
  const kept = same && seen.older && seen.older.until > since ? seen.older : undefined
  const older = foldRange(kept, dropped)
  if (same && sameTrades(trades, known) && older === seen.older) return seen
  return { symbol: live.symbol, day: live.day, trades, ...(older ? { older } : {}) }
}

export const withSeenRange = (live: LivePrice | null, seen: SeenTrades | null): LivePrice | null => {
  if (!live || live.source !== undefined || !seen || (seen.trades.length === 0 && !seen.older)) return live
  const prices = seen.trades.map((trade) => trade.price)
  const highs = seen.older ? [...prices, seen.older.high] : prices
  const lows = seen.older ? [...prices, seen.older.low] : prices
  return { ...live, high: Math.max(...highs), low: Math.min(...lows) }
}
