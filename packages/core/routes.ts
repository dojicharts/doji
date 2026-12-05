import { type YahooStatus, isBackupSourceId } from '../shared/backupSources'
import { MAX_CALENDAR_SYMBOLS } from '../shared/earningsCalendarBatches'
import { MAX_METRICS_SYMBOLS } from '../shared/limits'
import { normalizeState } from '../shared/normalizeState'
import { type StateChanges, applyChanges } from '../shared/stateChanges'
import { SYMBOL_PATTERN } from '../shared/symbols'
import type { HistoryCache } from './historyCache'
import type { Logo, LogoStore } from './logoStore'
import type { EarningsSource } from './provider/earnings'
import type { BackupHistory } from './backupHistory'
import { type BackupKeys, isBackupKeyError } from './backupKey'
import { type GoogleErrorKind, isGoogleError } from './googleAuth'
import type { GoogleSync } from './googleSync'
import type { NewsCache } from './newsCache'
import { resolveSymbols } from './resolveSymbols'
import type { ProfileSource } from './provider/profile'
import { type Telegram, type TelegramErrorKind, isTelegramError } from './telegram'
import { type DataProvider, isProviderError } from './provider/yahoo'
import { type LocalStateFile, type SaveBy, type SaveOutcome, type StateStore, isUnreadableState } from './stateStore'
import type { WatchMetrics } from './watchMetrics'

export type ApiRequest = { method: string; path: string; query: URLSearchParams; body: unknown }

export type ApiResult = { status: number; body: unknown } | { status: 200; image: Logo }

type ApiDeps = {
  history: HistoryCache
  provider: DataProvider
  // Without `repair` there is no file to go on with.
  state: StateStore & Partial<Pick<LocalStateFile, 'repair'>>
  logos: LogoStore
  earnings: EarningsSource
  telegram: Telegram
  metrics: WatchMetrics
  profiles: ProfileSource
  news: NewsCache
  testPrices?: (prices: Record<string, number>) => Promise<unknown>
  backup?: Pick<BackupHistory, 'serve'>
  backupKeys: BackupKeys
  yahoo?: () => Promise<YahooStatus>
  testYahoo?: (outage: { down: boolean; quotesDown: boolean }) => void
  google?: GoogleSync
}

type Route = (request: ApiRequest) => Promise<ApiResult>

const LOCAL_HOSTNAMES = ['127.0.0.1', 'localhost', '[::1]']
const OWN_FETCH_SITES = ['same-origin', 'none']
const WRITING_METHODS = ['PUT', 'PATCH']
const MAX_RESOLVE_GROUPS = 50
const MAX_CANDIDATES = 5
const PAGE_MAX_LENGTH = 64

const ok = (body: unknown): ApiResult => ({ status: 200, body })

const symbolsIn = (query: URLSearchParams, most: number): string[] =>
  [
    ...new Set(
      (query.get('symbols') ?? '')
        .split(',')
        .filter((symbol) => SYMBOL_PATTERN.test(symbol))
        .map((symbol) => symbol.toUpperCase()),
    ),
  ].slice(0, most)

const fail = (status: number, error: string): ApiResult => ({ status, body: { error } })

const TELEGRAM_STATUS: Record<TelegramErrorKind, number> = {
  invalid_token: 400,
  not_connected: 409,
  no_message: 409,
  not_linked: 409,
  unavailable: 502,
}

const GOOGLE_STATUS: Record<GoogleErrorKind, number> = {
  not_configured: 409,
  invalid_state: 400,
  denied: 400,
  expired: 409,
  offline: 502,
  unavailable: 502,
}

const failureFor = (error: unknown): ApiResult => {
  // Not a 409, which a page takes for a newer save to read. Only what is wrong is told, never the settings.
  if (isUnreadableState(error)) return { status: 500, body: { error: 'unreadable_state', problem: error.problem } }
  if (isTelegramError(error)) return fail(TELEGRAM_STATUS[error.kind], error.kind)
  if (isGoogleError(error)) return fail(GOOGLE_STATUS[error.kind], error.kind)
  if (!isProviderError(error)) return fail(500, 'internal')
  if (error.kind === 'not_found') return fail(404, 'not_found')
  return fail(502, 'unavailable')
}

// A save may say which page it comes from, and which of that page's sends it is.
type SaveRequest = { rev: number; page?: unknown; seq?: unknown }

const writerOf = ({ page, seq }: SaveRequest): SaveBy | undefined => {
  if (typeof page !== 'string' || page.length === 0 || page.length > PAGE_MAX_LENGTH) return undefined
  return typeof seq === 'number' && Number.isSafeInteger(seq) && seq > 0 ? { page, seq } : undefined
}

const isWholeState = (body: unknown): body is SaveRequest => {
  const candidate = body as { rev?: unknown; watchlists?: unknown; lines?: unknown } | null
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    Number.isInteger(candidate.rev) &&
    Array.isArray(candidate.watchlists) &&
    typeof candidate.lines === 'object' &&
    candidate.lines !== null &&
    !Array.isArray(candidate.lines)
  )
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isBySymbol = (value: unknown, isPart: (part: unknown) => boolean): boolean =>
  value === undefined || (isRecord(value) && Object.values(value).every(isPart))

const isStateChange = (body: unknown): body is SaveRequest & { changes: StateChanges } => {
  if (!isRecord(body) || !Number.isInteger(body.rev) || !isRecord(body.changes)) return false
  const { lines, notesBySymbol } = body.changes
  return isBySymbol(lines, Array.isArray) && isBySymbol(notesBySymbol, (note) => typeof note === 'string')
}

export const expectsBody = (method: string): boolean => WRITING_METHODS.includes(method)

export const parseRequestUrl = (target: string | undefined): URL | null => {
  try {
    return new URL(target ?? '/', 'http://127.0.0.1')
  } catch {
    return null
  }
}

export const isLocalHost = (host: string | undefined): boolean =>
  host !== undefined && LOCAL_HOSTNAMES.includes(host.replace(/:\d+$/, ''))

export const isOwnRequest = (fetchSite: string | string[] | undefined): boolean =>
  fetchSite === undefined || (typeof fetchSite === 'string' && OWN_FETCH_SITES.includes(fetchSite))

const savedAnswer = (outcome: SaveOutcome): ApiResult =>
  outcome.ok ? ok({ ok: true, rev: outcome.rev }) : fail(409, 'conflict')

export const createApi = (deps: ApiDeps): Route => {
  // Settles once every save received so far has.
  let received: Promise<unknown> = Promise.resolve()

  const receive = (outcome: Promise<SaveOutcome>): Promise<SaveOutcome> => {
    // Resolves to nothing: the list of results would hold the one before it, and so every result there has been.
    received = Promise.allSettled([received, outcome]).then(() => undefined)
    return outcome
  }

  const withGoogle = async (work: (google: GoogleSync) => Promise<unknown>): Promise<ApiResult> =>
    deps.google ? ok(await work(deps.google)) : fail(404, 'not_found')

  const routes: Record<string, Route> = {
    'GET /api/history': async ({ query }) => {
      const symbol = query.get('symbol') ?? ''
      if (!SYMBOL_PATTERN.test(symbol)) return fail(400, 'invalid_symbol')
      if (query.get('cached') === '1') return ok(await deps.history.peek(symbol))
      const backup = deps.backup
      return ok(await (backup ? backup.serve(symbol, () => deps.history.get(symbol)) : deps.history.get(symbol)))
    },
    'GET /api/search': async ({ query }) => {
      const text = (query.get('q') ?? '').trim()
      if (!text) return ok([])
      return ok(await deps.provider.search(text))
    },
    'GET /api/quotes': async ({ query }) => {
      const symbols = (query.get('symbols') ?? '')
        .split(',')
        .filter((symbol) => SYMBOL_PATTERN.test(symbol))
        .map((symbol) => symbol.toUpperCase())
      if (symbols.length === 0) return ok([])
      return ok(await deps.provider.quotes(symbols))
    },
    'GET /api/resolve': async ({ query }) => {
      const groups = (query.get('symbols') ?? '')
        .split(',')
        .filter(Boolean)
        .map((group) =>
          group
            .split('|')
            .filter((symbol) => SYMBOL_PATTERN.test(symbol))
            .map((symbol) => symbol.toUpperCase())
            .slice(0, MAX_CANDIDATES),
        )
      if (groups.length > MAX_RESOLVE_GROUPS) return fail(400, 'too_many_symbols')
      return ok({ found: await resolveSymbols(groups, async (symbol) => (await deps.history.get(symbol, false)).info) })
    },
    'GET /api/logo': async ({ query }) => {
      const symbol = query.get('symbol') ?? ''
      if (!SYMBOL_PATTERN.test(symbol)) return fail(400, 'invalid_symbol')
      const image = await deps.logos.get(symbol)
      return image ? { status: 200, image } : fail(404, 'not_found')
    },
    'GET /api/news': async ({ query }) => {
      const symbol = query.get('symbol') ?? ''
      if (!SYMBOL_PATTERN.test(symbol)) return fail(400, 'invalid_symbol')
      return ok(await deps.news.get(symbol))
    },
    'GET /api/profile': async ({ query }) => {
      const symbol = query.get('symbol') ?? ''
      if (!SYMBOL_PATTERN.test(symbol)) return fail(400, 'invalid_symbol')
      const profile = await deps.profiles.get(symbol)
      return profile ? ok(profile) : fail(404, 'not_found')
    },
    'GET /api/earnings': async ({ query }) => {
      const symbol = query.get('symbol') ?? ''
      if (!SYMBOL_PATTERN.test(symbol)) return fail(400, 'invalid_symbol')
      return ok(await deps.earnings.get(symbol))
    },
    'GET /api/watchlist/metrics': async ({ query }) => {
      const symbols = symbolsIn(query, MAX_METRICS_SYMBOLS)
      if (symbols.length === 0) return ok({ metrics: {}, pending: 0 })
      return ok(await deps.metrics.read(symbols, query.get('level') === '1', query.get('all') === '1'))
    },
    'GET /api/earnings/calendar': async ({ query }) => {
      const symbols = symbolsIn(query, MAX_CALENDAR_SYMBOLS)
      if (symbols.length > 0) deps.earnings.warm(symbols).catch(() => undefined)
      const earnings = Object.fromEntries(
        symbols.flatMap((symbol) => {
          const found = deps.earnings.peek(symbol)
          return found ? [[symbol, found]] : []
        }),
      )
      return ok({ earnings, pending: deps.earnings.pending() })
    },
    'GET /api/telegram': async () => ok(await deps.telegram.status()),
    'PUT /api/telegram': async ({ body }) => {
      const token = (body as { token?: unknown } | null)?.token
      if (typeof token !== 'string') return fail(400, 'invalid_token')
      return ok(await deps.telegram.connect(token))
    },
    'POST /api/telegram/link': async () => ok(await deps.telegram.link()),
    'POST /api/telegram/test': async () => {
      await deps.telegram.test()
      return ok({ ok: true })
    },
    'DELETE /api/telegram': async () => ok(await deps.telegram.disconnect()),
    'GET /api/google': () => withGoogle((google) => google.status()),
    'POST /api/google/sign-in': () => withGoogle((google) => google.signIn()),
    'DELETE /api/google/sign-in': () => withGoogle((google) => google.cancelSignIn()),
    'POST /api/google/sync': () => withGoogle((google) => google.syncNow()),
    'PUT /api/google/choice': async ({ body }) => {
      if (!deps.google) return fail(404, 'not_found')
      const { keep, choice } = (body ?? {}) as { keep?: unknown; choice?: unknown }
      if ((keep !== 'local' && keep !== 'drive') || typeof choice !== 'string') return fail(400, 'invalid_choice')
      return ok(await deps.google.choose(keep, choice))
    },
    // Sign out of this computer only: the access stays in the Google account, and the other computers go on.
    'DELETE /api/google': () => withGoogle((google) => google.signOut()),
    // The access goes in the whole account, so every computer has to sign in again.
    'POST /api/google/revoke': () => withGoogle((google) => google.revokeAccess()),
    // A POST because reading it spends it: only one asker is told.
    'POST /api/google/arrival': () => withGoogle(async (google) => ({ email: google.takeArrival() })),
    'GET /api/yahoo': async () => (deps.yahoo ? ok(await deps.yahoo()) : fail(404, 'not_found')),
    'GET /api/backup': async () => ok(await deps.backupKeys.status()),
    'PUT /api/backup': async ({ body }) => {
      const { source, key } = (body ?? {}) as { source?: unknown; key?: unknown }
      if (!isBackupSourceId(source)) return fail(400, 'invalid_source')
      if (typeof key !== 'string') return fail(400, 'invalid_key')
      try {
        return ok(await deps.backupKeys.set(source, key))
      } catch (error) {
        if (isBackupKeyError(error)) return fail(400, 'invalid_key')
        throw error
      }
    },
    'DELETE /api/backup': async ({ query }) => {
      const source = query.get('source')
      if (!isBackupSourceId(source)) return fail(400, 'invalid_source')
      return ok(await deps.backupKeys.clear(source))
    },
    'PUT /api/test/yahoo': async ({ body }) => {
      if (!deps.testYahoo) return fail(404, 'not_found')
      const wanted = (body ?? {}) as { down?: unknown; quotesDown?: unknown }
      const outage = { down: wanted.down === true, quotesDown: wanted.quotesDown === true }
      deps.testYahoo(outage)
      return ok(outage)
    },
    'PUT /api/test/prices': async ({ body }) => {
      if (!deps.testPrices) return fail(404, 'not_found')
      const prices = Object.fromEntries(
        Object.entries(isRecord(body) ? body : {}).filter(
          (entry): entry is [string, number] => SYMBOL_PATTERN.test(entry[0]) && typeof entry[1] === 'number' && Number.isFinite(entry[1]),
        ),
      )
      return ok({ fired: await deps.testPrices(prices) })
    },
    // A page reloaded while a save is held up has to start from what that save writes, or its next one is refused.
    'GET /api/state': async () => {
      await received
      return ok(await deps.state.read())
    },
    'PUT /api/state': async ({ body }) => {
      if (!isWholeState(body)) return fail(400, 'invalid_state')
      return savedAnswer(await receive(deps.state.save(normalizeState(body), body.rev, writerOf(body))))
    },
    // PUT, since only the body of a PUT or a PATCH is read.
    'PUT /api/state/repair': async ({ body }) => {
      if (!deps.state.repair) return fail(404, 'not_found')
      const problem = (body as { problem?: unknown } | null)?.problem
      if (typeof problem !== 'string') return fail(400, 'invalid_problem')
      return (await deps.state.repair(problem)) ? ok({ ok: true }) : fail(409, 'conflict')
    },
    // Changes go over the settings as the saves received before them leave them, so that none of those is undone.
    'PATCH /api/state': async ({ body }) => {
      if (!isStateChange(body)) return fail(400, 'invalid_state')
      const outcome = received.then(async () => {
        const current = await deps.state.read()
        return deps.state.save(normalizeState(applyChanges(current, body.changes)), body.rev, writerOf(body))
      })
      return savedAnswer(await receive(outcome))
    },
  }

  return async (request) => {
    const key = `${request.method} ${request.path}`
    if (!Object.hasOwn(routes, key)) return fail(404, 'not_found')
    try {
      return await routes[key](request)
    } catch (error) {
      return failureFor(error)
    }
  }
}
