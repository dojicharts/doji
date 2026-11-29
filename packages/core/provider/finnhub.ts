import { BACKUP_NAMES } from '../../../shared/backupSources'
import type { Quote } from '../../../shared/types'
import { type BackupFetch, type QuoteSource, askWithin } from './backupSource'
import { marketSymbol } from './backupSymbols'
import { createRequestBudget } from './requestBudget'
import { providerError } from './yahoo'

const NAME = BACKUP_NAMES.finnhub
// Below the free plan's 60 requests a minute and 30 a second.
const BUDGET = [
  { max: 50, ms: 60_000 },
  { max: 20, ms: 1000 },
]

// The free plan only covers the US market.
const tickerOf = (symbol: string): string | null => {
  const market = marketSymbol(symbol)
  return market?.kind === 'us' ? market.ticker : null
}

const isPositive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

// `c` is the last price, `pc` the previous close and `t` the time in seconds. A symbol it has no price for comes as zeros.
export const parseFinnhubQuote = (json: unknown, symbol: string): Quote => {
  const { c, pc, t } = (json ?? {}) as { c?: unknown; pc?: unknown; t?: unknown }
  if (!isPositive(c) || !isPositive(pc)) throw providerError('not_found', `${NAME} has no price for the symbol`)
  const change = c - pc
  return {
    symbol,
    price: c,
    change,
    changePercent: (change / pc) * 100,
    ...(isPositive(t) ? { time: t * 1000 } : {}),
    timezone: 'America/New_York',
    currency: 'USD',
  }
}

type Deps = { fetch: BackupFetch; apiUrl: string; key: () => Promise<string | null>; now: () => Date }

export const createFinnhub = (deps: Deps): QuoteSource => {
  const budget = createRequestBudget(BUDGET, deps.now)

  const quote = async (symbol: string): Promise<Quote> => {
    const key = await deps.key()
    if (!key) throw providerError('unavailable', `No ${NAME} key`)
    const ticker = tickerOf(symbol)
    if (!ticker) throw providerError('not_found', `${NAME} does not cover this symbol here`)
    const query = new URLSearchParams({ symbol: ticker.replace('-', '.'), token: key })
    const json = await askWithin(budget, deps.fetch, `${deps.apiUrl}/quote?${query}`, NAME)
    return parseFinnhubQuote(json, symbol.trim().toUpperCase())
  }

  return {
    name: NAME,
    ready: async () => (await deps.key()) !== null,
    covers: (symbol) => tickerOf(symbol) !== null,
    quote,
  }
}
