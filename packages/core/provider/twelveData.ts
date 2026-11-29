import { BACKUP_NAMES } from '../../../shared/backupSources'
import type { Bar, History } from '../../../shared/types'
import { type BackupFetch, type HistorySource, askWithin } from './backupSource'
import { marketSymbol } from './backupSymbols'
import { createRequestBudget } from './requestBudget'
import { providerError } from './yahoo'

const TWELVE_DATA = BACKUP_NAMES.twelveData

const OUTPUT_SIZE = 5000
// The free plan: 8 requests a minute and 800 a day.
const BUDGET = [
  { max: 8, ms: 60_000 },
  { max: 800, ms: 24 * 60 * 60_000 },
]
const KEEP_MS = 15 * 60_000
const RETRY_MS = 60_000

export const twelveSymbol = (symbol: string): string | null => {
  const market = marketSymbol(symbol)
  if (!market) return null
  if (market.kind === 'us') return market.ticker.replace('-', '.')
  return market.kind === 'pair' ? `${market.from}/${market.to}` : `${market.base}/${market.quote}`
}

const numberOf = (value: unknown): number | null => {
  const parsed = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : Number.NaN
  return Number.isFinite(parsed) ? parsed : null
}

export const parseTwelveSeries = (json: unknown, symbol: string, fetchedAt: string): History => {
  const answer = (json ?? {}) as { meta?: Record<string, unknown>; values?: unknown[] }
  const bars = (Array.isArray(answer.values) ? answer.values : [])
    .flatMap((raw): Bar[] => {
      const row = (raw ?? {}) as Record<string, unknown>
      const time = typeof row.datetime === 'string' ? row.datetime.slice(0, 10) : ''
      const [open, high, low, close] = [row.open, row.high, row.low, row.close].map(numberOf)
      if (!time || open === null || high === null || low === null || close === null) return []
      return [{ time, open, high, low, close, volume: numberOf(row.volume) ?? 0 }]
    })
    .sort((a, b) => a.time.localeCompare(b.time))
  const meta = answer.meta ?? {}
  const currency = typeof meta.currency === 'string' ? { currency: meta.currency } : {}
  return {
    info: { symbol, name: symbol, exchange: typeof meta.exchange === 'string' ? meta.exchange : '' },
    bars,
    splits: [],
    fetchedAt,
    stale: false,
    source: TWELVE_DATA,
    ...currency,
  }
}

type Deps = { fetch: BackupFetch; apiUrl: string; key: () => Promise<string | null>; now: () => Date }

export const createTwelveData = (deps: Deps): HistorySource => {
  const budget = createRequestBudget(BUDGET, deps.now)

  const history = async (symbol: string): Promise<History> => {
    const key = await deps.key()
    if (!key) throw providerError('unavailable', 'No Twelve Data key')
    const wanted = twelveSymbol(symbol)
    if (!wanted) throw providerError('not_found', 'Twelve Data does not cover this symbol here')
    const query = new URLSearchParams({ symbol: wanted, interval: '1day', outputsize: String(OUTPUT_SIZE), order: 'asc', apikey: key })
    const json = (await askWithin(budget, deps.fetch, `${deps.apiUrl}/time_series?${query}`, TWELVE_DATA)) as { status?: unknown } | null
    if (json?.status !== 'ok') throw providerError('unavailable', 'Twelve Data refused the request')
    return parseTwelveSeries(json, symbol, deps.now().toISOString())
  }

  return {
    name: TWELVE_DATA,
    depth: 'full',
    keepMs: KEEP_MS,
    retryMs: RETRY_MS,
    ready: async () => (await deps.key()) !== null,
    history,
  }
}
