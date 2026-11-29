import { BACKUP_NAMES } from '../../../shared/backupSources'
import type { Bar, History } from '../../../shared/types'
import { type BackupFetch, type HistorySource, askWithin } from './backupSource'
import { marketSymbol } from './backupSymbols'
import { createRequestBudget } from './requestBudget'
import { providerError } from './yahoo'

const NAME = BACKUP_NAMES.alphaVantage
// The free plan: 25 requests a day, so an answer is kept for long and a failure is not retried soon. It also refuses
// requests less than a second apart; the margin is for what the network may bunch up.
const BUDGET = [
  { max: 1, ms: 1200 },
  { max: 25, ms: 24 * 60 * 60_000 },
]
const KEEP_MS = 6 * 60 * 60_000
const RETRY_MS = 30 * 60_000
const SERIES = ['Time Series (Daily)', 'Time Series FX (Daily)', 'Time Series (Digital Currency Daily)']
const PRICES = ['1. open', '2. high', '3. low', '4. close']
const DAY = /^\d{4}-\d{2}-\d{2}$/

type Wanted = { query: Record<string, string>; currency: string }

// `outputsize` is never sent: its default, the latest 100 days, is what the free plan gives.
const wantedFor = (symbol: string): Wanted | null => {
  const market = marketSymbol(symbol)
  if (!market) return null
  if (market.kind === 'pair') {
    return { query: { function: 'FX_DAILY', from_symbol: market.from, to_symbol: market.to }, currency: market.to }
  }
  if (market.kind === 'crypto') {
    return { query: { function: 'DIGITAL_CURRENCY_DAILY', symbol: market.base, market: market.quote }, currency: market.quote }
  }
  // Share classes (BRK-B) are left out: how Alpha Vantage names them has not been checked.
  return market.ticker.includes('-') ? null : { query: { function: 'TIME_SERIES_DAILY', symbol: market.ticker }, currency: 'USD' }
}

const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

const numberOf = (value: unknown): number | null => {
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN
  return Number.isFinite(parsed) ? parsed : null
}

const barOf = ([day, raw]: [string, unknown]): Bar[] => {
  const row = recordOf(raw)
  const [open, high, low, close] = PRICES.map((field) => numberOf(row[field]))
  if (!DAY.test(day) || open === null || high === null || low === null || close === null) return []
  return [{ time: day, open, high, low, close, volume: numberOf(row['5. volume']) ?? 0 }]
}

// Prices are as traded, not adjusted for splits. A refusal comes with HTTP 200, as an `Information` or a `Note`.
export const parseAlphaSeries = (json: unknown, symbol: string, currency: string, fetchedAt: string): History => {
  const answer = recordOf(json)
  if ('Error Message' in answer) throw providerError('not_found', `${NAME} does not know the symbol`)
  if ('Information' in answer || 'Note' in answer) throw providerError('unavailable', `${NAME} refused the request`)
  const bars = SERIES.flatMap((name) => Object.entries(recordOf(answer[name])))
    .flatMap(barOf)
    .sort((a, b) => a.time.localeCompare(b.time))
  if (bars.length === 0) throw providerError('unavailable', `${NAME} sent no prices`)
  return {
    info: { symbol, name: symbol, exchange: '' },
    bars,
    splits: [],
    fetchedAt,
    stale: false,
    source: NAME,
    currency,
  }
}

type Deps = { fetch: BackupFetch; apiUrl: string; key: () => Promise<string | null>; now: () => Date }

export const createAlphaVantage = (deps: Deps): HistorySource => {
  const budget = createRequestBudget(BUDGET, deps.now)

  const history = async (symbol: string): Promise<History> => {
    const key = await deps.key()
    if (!key) throw providerError('unavailable', `No ${NAME} key`)
    const wanted = wantedFor(symbol)
    if (!wanted) throw providerError('not_found', `${NAME} does not cover this symbol here`)
    const query = new URLSearchParams({ ...wanted.query, apikey: key })
    const json = await askWithin(budget, deps.fetch, `${deps.apiUrl}/query?${query}`, NAME)
    return parseAlphaSeries(json, symbol, wanted.currency, deps.now().toISOString())
  }

  return {
    name: NAME,
    depth: 'recent',
    keepMs: KEEP_MS,
    retryMs: RETRY_MS,
    ready: async () => (await deps.key()) !== null,
    history,
  }
}
