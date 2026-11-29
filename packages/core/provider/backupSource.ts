import type { History, Quote } from '../../../shared/types'
import type { RequestBudget } from './requestBudget'
import { isProviderError, providerError } from './yahoo'

export type BackupFetch = (url: string) => Promise<{ status: number; text: () => Promise<string> }>

export type HistorySource = {
  name: string
  // 'full' gives a whole history; 'recent' only the latest bars, which help most joined to a saved one.
  depth: 'full' | 'recent'
  // For how long an answer, or a failure, stands before the source is asked again about the same symbol.
  keepMs: number
  retryMs: number
  ready: () => Promise<boolean>
  history: (symbol: string) => Promise<History>
}

export type QuoteSource = {
  name: string
  ready: () => Promise<boolean>
  covers: (symbol: string) => boolean
  quote: (symbol: string) => Promise<Quote>
}

const PAUSE_AFTER_REFUSAL_MS = 60_000

// The errors carry neither the URL nor what the provider says: the URL holds the key, and its text may too.
export const askJson = async (fetch: BackupFetch, url: string, name: string): Promise<unknown> => {
  const answer = await fetch(url).catch(() => null)
  if (answer?.status === 429) throw providerError('rate_limited', `${name} takes no more requests for now`)
  if (!answer || answer.status !== 200) throw providerError('unavailable', `${name} did not answer`)
  return answer
    .text()
    .then((text): unknown => JSON.parse(text))
    .catch(() => {
      throw providerError('unavailable', `${name} sent a broken answer`)
    })
}

// A request counts against the budget only when it is about to go out, and a provider that says "too many" is left alone.
export const askWithin = async (budget: RequestBudget, fetch: BackupFetch, url: string, name: string): Promise<unknown> => {
  if (!budget.take()) throw providerError('rate_limited', `${name} has no requests left for now`)
  return askJson(fetch, url, name).catch((error: unknown) => {
    if (isProviderError(error) && error.kind === 'rate_limited') budget.pause(PAUSE_AFTER_REFUSAL_MS)
    throw error
  })
}
