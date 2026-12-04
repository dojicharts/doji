import { askInBatches } from '../shared/earningsCalendarBatches'
import type { AppState, CompanyProfile, Earnings, History, NewsItem, Quote } from '../shared/types'

export type SaveOutcome = 'saved' | 'conflict'

export type DojiApi = {
  getState: () => Promise<AppState>
  saveState: (state: AppState) => Promise<SaveOutcome>
  getHistory: (symbol: string) => Promise<History>
  getQuotes: (symbols: string[]) => Promise<Quote[]>
  getEarningsCalendar: (symbols: string[]) => Promise<{ earnings: Record<string, Earnings>; pending: number }>
  getProfile: (symbol: string) => Promise<CompanyProfile>
  getNews: (symbol: string) => Promise<NewsItem[]>
  getEarnings: (symbol: string) => Promise<Earnings>
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

// `unreachable` is what to say when fetch fails: how to start doji depends on who runs the program.
type ApiDeps = { baseUrl: string; fetch?: FetchLike; unreachable?: string }

const CONFLICT = 409
const NOT_FOUND = 404

const failureOf = async (response: Response): Promise<Error> => {
  const body = (await response.json().catch(() => null)) as { error?: unknown } | null
  const code = typeof body?.error === 'string' ? body.error : 'no detail'
  if (code === 'unreadable_state') return new Error('doji cannot read its settings (state.json). Open doji to see what is wrong.')
  return new Error(`doji answered ${response.status} (${code}).`)
}

export const isMissingSymbol = (error: unknown): boolean =>
  error instanceof Error && (error as { missing?: unknown }).missing === true

export const createDojiApi = ({ baseUrl, fetch = globalThis.fetch, unreachable = `doji is not running at ${baseUrl}.` }: ApiDeps): DojiApi => {
  const send = async (path: string, init?: RequestInit): Promise<Response> => {
    try {
      return await fetch(`${baseUrl}${path}`, init)
    } catch {
      throw new Error(unreachable)
    }
  }

  const read = async <T>(path: string, missing?: string): Promise<T> => {
    const response = await send(path)
    if (response.status === NOT_FOUND && missing) throw Object.assign(new Error(missing), { missing: true })
    if (!response.ok) throw await failureOf(response)
    return (await response.json()) as T
  }

  const saveState = async (state: AppState): Promise<SaveOutcome> => {
    const response = await send('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    })
    if (response.status === CONFLICT) return 'conflict'
    if (!response.ok) throw await failureOf(response)
    return 'saved'
  }

  return {
    getState: () => read('/api/state'),
    saveState,
    getHistory: (symbol) => read(`/api/history?symbol=${encodeURIComponent(symbol)}`, `doji has no data for ${symbol}.`),
    getQuotes: (symbols) => read(`/api/quotes?symbols=${symbols.map(encodeURIComponent).join(',')}`),
    getEarningsCalendar: (symbols) => askInBatches(symbols, (batch) => read(`/api/earnings/calendar?symbols=${batch.map(encodeURIComponent).join(',')}`)),
    getEarnings: (symbol) => read(`/api/earnings?symbol=${encodeURIComponent(symbol)}`),
    getNews: (symbol) => read(`/api/news?symbol=${encodeURIComponent(symbol)}`),
    getProfile: (symbol) => read(`/api/profile?symbol=${encodeURIComponent(symbol)}`, `Yahoo has no company data for ${symbol}.`),
  }
}
