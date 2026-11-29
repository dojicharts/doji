import type { BackupSourceId, BackupStatus } from '../../shared/backupSources'
import { MAX_METRICS_SYMBOLS } from '../../shared/limits'
import { type CalendarAnswer, askInBatches } from '../../shared/earningsCalendarBatches'
import { changesSinceAny } from '../../shared/stateChanges'
import type { SymbolMetrics } from '../../shared/symbolMetrics'
import type { AppState, CompanyProfile, Earnings, History, NewsItem, Quote, SymbolInfo } from '../../shared/types'
import type { SaveLink, SaveResult } from '../state/stateSync'

export type ApiError = Error & { code: string }

const KEEPALIVE_SAFE_BYTES = 60_000

const apiError = (code: string): ApiError => Object.assign(new Error(code), { code })

export const isApiError = (error: unknown): error is ApiError =>
  error instanceof Error && typeof (error as { code?: unknown }).code === 'string'

const send = async (path: string, init?: RequestInit): Promise<Response> => {
  try {
    return await fetch(path, init)
  } catch {
    throw apiError('network')
  }
}

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await send(path, init)
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const code = (body as { error?: unknown } | null)?.error
    throw apiError(typeof code === 'string' ? code : 'unavailable')
  }
  return body as T
}

export type TelegramStatus = { connected: boolean; bot: string | null; linked: boolean }

export type TelegramApi = {
  status: () => Promise<TelegramStatus>
  connect: (token: string) => Promise<TelegramStatus>
  link: () => Promise<TelegramStatus>
  test: () => Promise<unknown>
  disconnect: () => Promise<TelegramStatus>
}

export const telegramApi: TelegramApi = {
  status: () => request('/api/telegram'),
  connect: (token) =>
    request('/api/telegram', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }),
  link: () => request('/api/telegram/link', { method: 'POST' }),
  test: () => request('/api/telegram/test', { method: 'POST' }),
  disconnect: () => request('/api/telegram', { method: 'DELETE' }),
}

export type BackupApi = {
  status: () => Promise<BackupStatus>
  save: (source: BackupSourceId, key: string) => Promise<BackupStatus>
  remove: (source: BackupSourceId) => Promise<BackupStatus>
}

export const backupApi: BackupApi = {
  status: () => request('/api/backup'),
  save: (source, key) =>
    request('/api/backup', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source, key }) }),
  remove: (source) => request(`/api/backup?source=${source}`, { method: 'DELETE' }),
}

export type GoogleSummary = { lists: number; symbols: number; drawings: number; changedAt: string | null }

export type GoogleStatus = {
  configured: boolean
  email: string | null
  sync: 'signedOut' | 'waiting' | 'idle' | 'syncing' | 'offline' | 'failed' | 'expired' | 'choose'
  signInUrl: string | null
  lastSyncAt: string | null
  choice: { id: string; local: GoogleSummary; drive: GoogleSummary } | null
  replacedRev: number | null
  replaced: 'copy' | 'merge' | null
  otherDoji: 'newer' | 'older' | null
}

export type GoogleApi = {
  status: () => Promise<GoogleStatus>
  signIn: () => Promise<{ url: string }>
  syncNow: () => Promise<GoogleStatus>
  choose: (keep: 'local' | 'drive', choice: string) => Promise<GoogleStatus>
  signOut: () => Promise<GoogleStatus>
}

export const googleApi: GoogleApi = {
  status: () => request('/api/google'),
  signIn: () => request('/api/google/sign-in', { method: 'POST' }),
  syncNow: () => request('/api/google/sync', { method: 'POST' }),
  choose: (keep, choice) =>
    request('/api/google/choice', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keep, choice }) }),
  signOut: () => request('/api/google', { method: 'DELETE' }),
}

const RELOAD_NOTICES = {
  copy: { seen: 'Your settings were replaced by the copy in Google Drive.', refused: 'Replaced by Google Drive. Last change not saved.' },
  merge: { seen: 'Your settings were merged with the changes in Google Drive.', refused: 'Merged with Google Drive. Last change not saved.' },
}

// Why the settings now at `rev` differ from those last seen at `since`, when Google Drive changed them in between.
// A change that was refused gets a shorter text, so that both facts fit in the top bar.
export const googleReloadNotice = async (rev: number, since: number, refused: boolean): Promise<string | null> => {
  const status = await googleApi.status().catch(() => null)
  const replacedRev = status?.replacedRev ?? null
  if (replacedRev === null || replacedRev <= since || replacedRev > rev) return null
  return RELOAD_NOTICES[status?.replaced ?? 'copy'][refused ? 'refused' : 'seen']
}

export const getHistory = (symbol: string): Promise<History> =>
  request(`/api/history?symbol=${encodeURIComponent(symbol)}`)

export const resolveSymbols = async (groups: string[][]): Promise<(SymbolInfo | null)[]> =>
  (await request<{ found: (SymbolInfo | null)[] }>(`/api/resolve?symbols=${encodeURIComponent(groups.map((group) => group.join('|')).join(','))}`)).found

export const getKeptHistory = (symbol: string): Promise<History> =>
  request(`/api/history?symbol=${encodeURIComponent(symbol)}&cached=1`)

export const searchSymbols = (query: string): Promise<SymbolInfo[]> =>
  request(`/api/search?q=${encodeURIComponent(query)}`)

export const getNews = (symbol: string): Promise<NewsItem[]> => request(`/api/news?symbol=${encodeURIComponent(symbol)}`)

export const getProfile = (symbol: string): Promise<CompanyProfile> => request(`/api/profile?symbol=${encodeURIComponent(symbol)}`)

export const getEarnings = (symbol: string): Promise<Earnings> => request(`/api/earnings?symbol=${encodeURIComponent(symbol)}`)

export type EarningsCalendarAnswer = CalendarAnswer

export const getEarningsCalendar = (symbols: string[]): Promise<EarningsCalendarAnswer> =>
  askInBatches(symbols, (batch) => request(`/api/earnings/calendar?symbols=${batch.map(encodeURIComponent).join(',')}`))

export type WatchMetricsAnswer = { metrics: Record<string, SymbolMetrics>; pending: number }

export const getWatchMetrics = async (symbols: string[], withLevel: boolean, everyList = false): Promise<WatchMetricsAnswer> => {
  const batches = Array.from({ length: Math.ceil(symbols.length / MAX_METRICS_SYMBOLS) }, (_, index) =>
    symbols.slice(index * MAX_METRICS_SYMBOLS, (index + 1) * MAX_METRICS_SYMBOLS),
  )
  const options = `${withLevel ? '&level=1' : ''}${everyList ? '&all=1' : ''}`
  const answers = await Promise.all(
    batches.map((batch) => request<WatchMetricsAnswer>(`/api/watchlist/metrics?symbols=${batch.map(encodeURIComponent).join(',')}${options}`)),
  )
  return {
    metrics: Object.assign({}, ...answers.map((answer) => answer.metrics)),
    pending: answers.reduce((sum, answer) => sum + answer.pending, 0),
  }
}

export const getQuotes = (symbols: string[]): Promise<Quote[]> =>
  request(`/api/quotes?symbols=${symbols.map(encodeURIComponent).join(',')}`)

export const getState = (): Promise<AppState> => request('/api/state')

const fitsKeepalive = (body: string): boolean => new TextEncoder().encode(body).length <= KEEPALIVE_SAFE_BYTES

// The bases are the states the server may hold: whichever it is, the changes sent must give this one.
const saveRequest = (state: AppState, leaving: boolean, bases: AppState[], link?: SaveLink): { method: string; body: string; keepalive: boolean } => {
  const whole = JSON.stringify({ ...state, ...link })
  if (!leaving) return { method: 'PUT', body: whole, keepalive: false }
  const wholeFits = fitsKeepalive(whole)
  if (wholeFits || bases.length === 0) return { method: 'PUT', body: whole, keepalive: wholeFits }
  const changes = JSON.stringify({ rev: state.rev, changes: changesSinceAny(bases, state), ...link })
  return { method: 'PATCH', body: changes, keepalive: fitsKeepalive(changes) }
}

export const putState = async (
  state: AppState,
  keepalive = false,
  bases: AppState[] = [],
  link?: SaveLink,
): Promise<SaveResult> => {
  try {
    const response = await fetch('/api/state', {
      ...saveRequest(state, keepalive, bases, link),
      headers: { 'Content-Type': 'application/json' },
    })
    if (response.status === 409) return { kind: 'conflict' }
    const body = (await response.json().catch(() => null)) as { rev?: unknown } | null
    const rev = body?.rev
    if (!response.ok || typeof rev !== 'number' || !Number.isInteger(rev)) return { kind: 'failed' }
    return { kind: 'saved', rev }
  } catch {
    return { kind: 'failed' }
  }
}
