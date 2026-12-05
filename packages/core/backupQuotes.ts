import type { Quote } from '../shared/types'
import type { QuoteSource } from './provider/backupSource'
import { isProviderError } from './provider/yahoo'

export type BackupQuotes = {
  serve: (symbols: string[], primary: (symbols: string[]) => Promise<Quote[]>) => Promise<Quote[]>
  failing: () => boolean
}

type Known = { askedAt: number; quote: Quote | null; quotedAt: number }

const FAILURES_BEFORE_BACKUP = 3
const ASK_AGAIN_MS = 60_000
const SERVE_MS = 5 * 60_000
// The backup is asked one symbol at a time, so a long list is gone through in rounds.
const PER_ROUND = 15

export const createBackupQuotes = (deps: { source: QuoteSource; now: () => Date }): BackupQuotes => {
  const known = new Map<string, Known>()
  const pending = new Map<string, Promise<void>>()
  let failures = 0

  const askedAt = (symbol: string): number => known.get(symbol)?.askedAt ?? 0

  const ask = (symbol: string): Promise<void> => {
    const at = deps.now().getTime()
    const request = deps.source
      .quote(symbol)
      .then((quote) => {
        known.set(symbol, { askedAt: at, quote: { ...quote, source: deps.source.name }, quotedAt: at })
      })
      .catch((error: unknown) => {
        const kind = isProviderError(error) ? error.kind : null
        // Rate limited, the symbol keeps its turn.
        if (kind === 'rate_limited') return
        const last = known.get(symbol)
        const quote = kind === 'not_found' ? null : (last?.quote ?? null)
        known.set(symbol, { askedAt: at, quote, quotedAt: last?.quotedAt ?? at })
      })
      .finally(() => {
        pending.delete(symbol)
      })
    pending.set(symbol, request)
    return request
  }

  // Asks for the symbols that have waited longest, and waits too for those already on their way.
  const refresh = async (symbols: string[]): Promise<void> => {
    const now = deps.now().getTime()
    const running = symbols.flatMap((symbol) => pending.get(symbol) ?? [])
    const due = symbols
      .filter((symbol) => !pending.has(symbol) && now - askedAt(symbol) >= ASK_AGAIN_MS)
      .sort((a, b) => askedAt(a) - askedAt(b))
      .slice(0, PER_ROUND)
    await Promise.all([...running, ...due.map(ask)])
  }

  const recent = (symbols: string[]): Quote[] => {
    const now = deps.now().getTime()
    return symbols.flatMap((symbol) => {
      const entry = known.get(symbol)
      return entry?.quote && now - entry.quotedAt < SERVE_MS ? [entry.quote] : []
    })
  }

  const serve = async (symbols: string[], primary: (symbols: string[]) => Promise<Quote[]>): Promise<Quote[]> => {
    let failure: unknown
    try {
      const quotes = await primary(symbols)
      failures = 0
      return quotes
    } catch (error) {
      failure = error
    }
    if (isProviderError(failure) && failure.kind === 'not_found') throw failure
    failures += 1
    if (failures < FAILURES_BEFORE_BACKUP || !(await deps.source.ready())) throw failure
    const covered = [...new Set(symbols.map((symbol) => symbol.toUpperCase()))].filter(deps.source.covers)
    await refresh(covered)
    const found = recent(covered)
    if (found.length === 0) throw failure
    return found
  }

  const failing = (): boolean => failures >= FAILURES_BEFORE_BACKUP

  return { serve, failing }
}
