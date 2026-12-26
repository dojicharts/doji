// What the interface asks of doji. It does not know who answers: each implementation is a connection to a doji.
import type { BackupSourceId, BackupStatus, YahooStatus } from '../../shared/backupSources'
import { MAX_METRICS_SYMBOLS } from '../../shared/limits'
import { type CalendarAnswer, askInBatches } from '../../shared/earningsCalendarBatches'
import { changesSinceAny } from '../../shared/stateChanges'
import type { SymbolMetrics } from '../../shared/symbolMetrics'
import type { AlertEvent, AppState, CompanyProfile, Earnings, History, LiveTick, NewsItem, Quote, StateProblem, SymbolInfo } from '../../shared/types'
import type { AiSetup } from '../domain/aiSetup'
import type { Message } from '../i18n/message'
import type { SaveLink, SaveResult } from '../state/stateSync'

// A request in the terms of doji's API. The body is JSON text.
export type DojiRequest = { method: string; path: string; body?: string; keepalive?: boolean }

// The body is null when the answer holds no JSON.
export type DojiAnswer = { status: number; body: unknown }

export type OpenTicks = (symbols: string[], onTicks: (ticks: LiveTick[]) => void) => () => void

export type OpenAlerts = (onAlerts: (alerts: AlertEvent[]) => void) => () => void

// Where a logo is: at an address an <img> asks for, or in what doji answers (null when there is none).
export type LogoSource = { at: (symbol: string) => string } | { load: (symbol: string) => Promise<string | null> }

export type Connection = {
  // Rejects when doji cannot be reached.
  send: (request: DojiRequest) => Promise<DojiAnswer>
  // The most a save may take to be sent as the page is left.
  leavingBytes: number
  logo: LogoSource
  openTicks: OpenTicks
  openAlerts: OpenAlerts
}

// `problem` says what doji cannot read of its settings, when that is why it refuses.
export type ApiError = Error & { code: string; problem?: StateProblem }

const apiError = (code: string, problem?: StateProblem): ApiError =>
  Object.assign(new Error(code), { code, ...(problem ? { problem } : {}) })

const UNREADABLE = 'unreadable_state'

export const isApiError = (error: unknown): error is ApiError =>
  error instanceof Error && typeof (error as { code?: unknown }).code === 'string'

export type TelegramStatus = { connected: boolean; bot: string | null; linked: boolean }

export type TelegramApi = {
  status: () => Promise<TelegramStatus>
  connect: (token: string) => Promise<TelegramStatus>
  link: () => Promise<TelegramStatus>
  test: () => Promise<unknown>
  disconnect: () => Promise<TelegramStatus>
}

export type BackupApi = {
  status: () => Promise<BackupStatus>
  save: (source: BackupSourceId, key: string) => Promise<BackupStatus>
  remove: (source: BackupSourceId) => Promise<BackupStatus>
}

export type GoogleSummary = { lists: number; symbols: number; drawings: number; changedAt: string | null }

export type Replaced = 'copy' | 'merge' | 'restored'

export type GoogleStatus = {
  configured: boolean
  email: string | null
  sync: 'signedOut' | 'waiting' | 'idle' | 'syncing' | 'offline' | 'failed' | 'expired' | 'choose' | 'held'
  signInUrl: string | null
  lastSyncAt: string | null
  choice: { id: string; local: GoogleSummary; drive: GoogleSummary } | null
  replacedRev: number | null
  replaced: Replaced | null
  replacedAt: string | null
  otherDoji: 'newer' | 'older' | null
}

export type GoogleApi = {
  status: () => Promise<GoogleStatus>
  signIn: () => Promise<{ url: string }>
  syncNow: () => Promise<GoogleStatus>
  choose: (keep: 'local' | 'drive', choice: string) => Promise<GoogleStatus>
  // Of this computer only.
  signOut: () => Promise<GoogleStatus>
  // Takes the access of doji away in the whole Google account, so it ends the sign-in of every computer.
  revokeAccess: () => Promise<GoogleStatus>
  cancelSignIn: () => Promise<GoogleStatus>
  // Who the last sign-in let in, answered once.
  arrival: () => Promise<{ email: string | null }>
}

const RELOAD_NOTICES: Record<Replaced, { seen: Message; refused: Message }> = {
  copy: { seen: { key: 'reload.copy.seen' }, refused: { key: 'reload.copy.refused' } },
  merge: { seen: { key: 'reload.merge.seen' }, refused: { key: 'reload.merge.refused' } },
  restored: { seen: { key: 'reload.restored.seen' }, refused: { key: 'reload.restored.refused' } },
}

// Why the settings now at `rev` differ from those last seen at `since`, when Google Drive changed them in between.
// A change that was refused gets a shorter text, so that both facts fit in the top bar. `rev` names the change of Drive.
export const googleReloadNotice = async (
  google: Pick<GoogleApi, 'status'>,
  rev: number,
  since: number,
  refused: boolean,
): Promise<{ message: Message; rev: number } | null> => {
  const status = await google.status().catch(() => null)
  const replacedRev = status?.replacedRev ?? null
  if (replacedRev === null || replacedRev <= since || replacedRev > rev) return null
  return { message: RELOAD_NOTICES[status?.replaced ?? 'copy'][refused ? 'refused' : 'seen'], rev: replacedRev }
}

export type EarningsCalendarAnswer = CalendarAnswer

export type WatchMetricsAnswer = { metrics: Record<string, SymbolMetrics>; pending: number }

// What the notification of a new version says. The title holds {version}.
export type UpdateTexts = { title: string; installed: string; onQuit: string; password: string }

export type UpdatesApi = {
  // The new version that waits for a restart, or null.
  waiting: () => Promise<string | null>
  // Calls once it is listening, and again each time a version is ready.
  onWaiting: (hear: () => void) => () => void
  restart: () => Promise<void>
  texts: (texts: UpdateTexts) => Promise<void>
}

export type DesktopApi = {
  startAtLogin: { get: () => Promise<boolean>; set: (on: boolean) => Promise<boolean> }
  onGoogleReturn?: (hear: () => void) => () => void
  saveFile?: (name: string, file: Blob, failed: string) => Promise<boolean>
  menuTexts: (texts: { open: string; quit: string }) => Promise<void>
  // How an AI app runs this very app as a program, for Settings to show.
  aiSetup?: () => Promise<AiSetup & { temporary: boolean }>
  updates?: UpdatesApi
}

export type DojiClient = {
  getState: () => Promise<AppState>
  // Never rejects: the result tells what became of the save.
  putState: (state: AppState, keepalive?: boolean, bases?: AppState[], link?: SaveLink) => Promise<SaveResult>
  // Has doji go on without what it cannot read of its settings, as asked about that problem. Rejects with the code
  // conflict when there is another by now.
  repairState: (problem: string) => Promise<unknown>
  getHistory: (symbol: string) => Promise<History>
  getKeptHistory: (symbol: string) => Promise<History>
  getQuotes: (symbols: string[]) => Promise<Quote[]>
  searchSymbols: (query: string) => Promise<SymbolInfo[]>
  resolveSymbols: (groups: string[][]) => Promise<(SymbolInfo | null)[]>
  getNews: (symbol: string) => Promise<NewsItem[]>
  getProfile: (symbol: string) => Promise<CompanyProfile>
  getEarnings: (symbol: string) => Promise<Earnings>
  getEarningsCalendar: (symbols: string[]) => Promise<EarningsCalendarAnswer>
  getWatchMetrics: (symbols: string[], withLevel: boolean, everyList?: boolean) => Promise<WatchMetricsAnswer>
  getYahooStatus: () => Promise<YahooStatus>
  telegram: TelegramApi
  backup: BackupApi
  google: GoogleApi
  logo: LogoSource
  openTicks: OpenTicks
  openAlerts: OpenAlerts
  desktop?: DesktopApi
}

const isOk = (status: number): boolean => status >= 200 && status < 300

const fits = (body: string, bytes: number): boolean => new TextEncoder().encode(body).length <= bytes

// The bases are the states the server may hold: whichever it is, the changes sent must give this one.
const saveRequest = (
  state: AppState,
  leaving: boolean,
  bases: AppState[],
  leavingBytes: number,
  link?: SaveLink,
): { method: string; body: string; keepalive: boolean } => {
  const whole = JSON.stringify({ ...state, ...link })
  if (!leaving) return { method: 'PUT', body: whole, keepalive: false }
  const wholeFits = fits(whole, leavingBytes)
  if (wholeFits || bases.length === 0) return { method: 'PUT', body: whole, keepalive: wholeFits }
  const changes = JSON.stringify({ rev: state.rev, changes: changesSinceAny(bases, state), ...link })
  return { method: 'PATCH', body: changes, keepalive: fits(changes, leavingBytes) }
}

// Every method is made once, here: the interface keeps them as dependencies of its effects.
export const createDojiClient = (connection: Connection): DojiClient => {
  const send = async (request: DojiRequest): Promise<DojiAnswer> => {
    try {
      return await connection.send(request)
    } catch {
      throw apiError('network')
    }
  }

  const request = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const answer = await send({ method, path, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    if (!isOk(answer.status)) {
      const { error: code, problem } = (answer.body ?? {}) as { error?: unknown; problem?: StateProblem }
      throw apiError(typeof code === 'string' ? code : 'unavailable', code === UNREADABLE ? problem : undefined)
    }
    return answer.body as T
  }

  const get = <T>(path: string): Promise<T> => request('GET', path)

  const putState: DojiClient['putState'] = async (state, keepalive = false, bases = [], link) => {
    try {
      const answer = await connection.send({ path: '/api/state', ...saveRequest(state, keepalive, bases, connection.leavingBytes, link) })
      if (answer.status === 409) return { kind: 'conflict' }
      if ((answer.body as { error?: unknown } | null)?.error === UNREADABLE) return { kind: 'failed', unreadable: true }
      const rev = (answer.body as { rev?: unknown } | null)?.rev
      if (!isOk(answer.status) || typeof rev !== 'number' || !Number.isInteger(rev)) return { kind: 'failed' }
      return { kind: 'saved', rev }
    } catch {
      return { kind: 'failed' }
    }
  }

  return {
    getState: () => get('/api/state'),
    putState,
    repairState: (problem) => request('PUT', '/api/state/repair', { problem }),
    getHistory: (symbol) => get(`/api/history?symbol=${encodeURIComponent(symbol)}`),
    getKeptHistory: (symbol) => get(`/api/history?symbol=${encodeURIComponent(symbol)}&cached=1`),
    getQuotes: (symbols) => get(`/api/quotes?symbols=${symbols.map(encodeURIComponent).join(',')}`),
    searchSymbols: (query) => get(`/api/search?q=${encodeURIComponent(query)}`),
    resolveSymbols: async (groups) =>
      (await get<{ found: (SymbolInfo | null)[] }>(`/api/resolve?symbols=${encodeURIComponent(groups.map((group) => group.join('|')).join(','))}`)).found,
    getNews: (symbol) => get(`/api/news?symbol=${encodeURIComponent(symbol)}`),
    getProfile: (symbol) => get(`/api/profile?symbol=${encodeURIComponent(symbol)}`),
    getEarnings: (symbol) => get(`/api/earnings?symbol=${encodeURIComponent(symbol)}`),
    getEarningsCalendar: (symbols) =>
      askInBatches(symbols, (batch) => get(`/api/earnings/calendar?symbols=${batch.map(encodeURIComponent).join(',')}`)),
    getYahooStatus: () => get('/api/yahoo'),
    getWatchMetrics: async (symbols, withLevel, everyList = false) => {
      const batches = Array.from({ length: Math.ceil(symbols.length / MAX_METRICS_SYMBOLS) }, (_, index) =>
        symbols.slice(index * MAX_METRICS_SYMBOLS, (index + 1) * MAX_METRICS_SYMBOLS),
      )
      const options = `${withLevel ? '&level=1' : ''}${everyList ? '&all=1' : ''}`
      const answers = await Promise.all(
        batches.map((batch) => get<WatchMetricsAnswer>(`/api/watchlist/metrics?symbols=${batch.map(encodeURIComponent).join(',')}${options}`)),
      )
      return {
        metrics: Object.assign({}, ...answers.map((answer) => answer.metrics)),
        pending: answers.reduce((sum, answer) => sum + answer.pending, 0),
      }
    },
    telegram: {
      status: () => get('/api/telegram'),
      connect: (token) => request('PUT', '/api/telegram', { token }),
      link: () => request('POST', '/api/telegram/link'),
      test: () => request('POST', '/api/telegram/test'),
      disconnect: () => request('DELETE', '/api/telegram'),
    },
    backup: {
      status: () => get('/api/backup'),
      save: (source, key) => request('PUT', '/api/backup', { source, key }),
      remove: (source) => request('DELETE', `/api/backup?source=${source}`),
    },
    google: {
      status: () => get('/api/google'),
      signIn: () => request('POST', '/api/google/sign-in'),
      syncNow: () => request('POST', '/api/google/sync'),
      choose: (keep, choice) => request('PUT', '/api/google/choice', { keep, choice }),
      signOut: () => request('DELETE', '/api/google'),
      revokeAccess: () => request('POST', '/api/google/revoke'),
      cancelSignIn: () => request('DELETE', '/api/google/sign-in'),
      arrival: () => request('POST', '/api/google/arrival'),
    },
    logo: connection.logo,
    openTicks: connection.openTicks,
    // A listener that fails to take an alert loses that one and keeps being told.
    openAlerts: (onAlerts) =>
      connection.openAlerts((alerts) => {
        try {
          onAlerts(alerts)
        } catch {
          return
        }
      }),
  }
}
