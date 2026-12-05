import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { expect, test } from 'vitest'
import { type AppState, type CompanyProfile, DEFAULT_STATE, type History, type StateProblem } from '../shared/types'
import { type DataProvider, providerError } from './provider/yahoo'
import { BACKUP_SOURCES, type BackupSourceId, type YahooStatus } from '../shared/backupSources'
import { googleError } from './googleAuth'
import type { GoogleStatus, GoogleSync } from './googleSync'
import { type ApiResult, createApi, expectsBody, isLocalHost, isOwnRequest, parseRequestUrl } from './routes'
import { type LocalStateFile, type SaveOutcome, type StateStore, unreadableState } from './stateStore'
import { type Telegram, isTelegramError, telegramError as telegramFailure } from './telegram'

const EMPTY_PROFILE: CompanyProfile = {
  kind: 'EQUITY',
  name: null,
  currency: 'USD',
  marketCap: null,
  totalAssets: null,
  trailingPE: null,
  forwardPE: null,
  dividendYield: null,
  beta: null,
  high52: null,
  low52: null,
  sector: null,
  industry: null,
  category: null,
  country: null,
  employees: null,
  website: null,
  summary: null,
}

const historyOf = (symbol: string): History => ({
  info: { symbol, name: `${symbol} Inc.`, exchange: 'NASDAQ' },
  bars: [{ time: '2026-11-23', open: 1, high: 2, low: 1, close: 2, volume: 3 }],
  splits: [],
  fetchedAt: '2026-11-23T20:00:00.000Z',
  stale: false,
})

const backupStatus = (keys: Map<BackupSourceId, string>) => ({
  sources: BACKUP_SOURCES.map((source) => ({ ...source, configured: keys.has(source.id) })),
})

type Overrides = {
  backup?: { serve: (symbol: string, primary: () => Promise<History>) => Promise<History> }
  testYahoo?: (outage: { down: boolean; quotesDown: boolean }) => void
  yahoo?: () => Promise<YahooStatus>
  telegram?: Partial<Telegram>
  testPrices?: (prices: Record<string, number>) => Promise<unknown>
  getHistory?: (symbol: string) => Promise<History>
  search?: DataProvider['search']
  quotes?: DataProvider['quotes']
  google?: GoogleSync
  state?: StateStore & Partial<Pick<LocalStateFile, 'repair'>>
}

const makeApi = (over: Overrides = {}) => {
  const saved: AppState[] = []
  const requested: {
    history: string[]
    notKept: string[]
    kept: string[]
    search: string[]
    quotes: string[][]
    logos: string[]
    earnings: string[]
    warmed: string[][]
    telegram: string[]
    metrics: string[]
    backupKeys: Map<BackupSourceId, string>
  } = {
    backupKeys: new Map(),
    metrics: [],
    earnings: [],
    warmed: [],
    telegram: [],
    history: [],
    notKept: [],
    kept: [],
    search: [],
    quotes: [],
    logos: [],
  }
  const api = createApi({
    history: {
      get: async (symbol, keep) => {
        requested.history.push(symbol)
        if (keep === false) requested.notKept.push(symbol)
        return (over.getHistory ?? (async (s: string) => historyOf(s)))(symbol)
      },
      peek: async (symbol) => {
        requested.kept.push(symbol)
        return historyOf(symbol)
      },
      kept: async () => null,
    },
    news: {
      get: async (symbol) => {
        if (symbol === 'ZZZZ') throw providerError('unavailable', 'down')
        return [{ id: 'n1', title: `${symbol} news`, publisher: 'Reuters', time: 1, url: 'https://example.com/n1' }]
      },
    },
    profiles: {
      get: async (symbol) => (symbol === 'ZZZZ' ? null : { ...EMPTY_PROFILE, name: `${symbol} Inc.` }),
    },
    metrics: {
      read: async (symbols, withLevel, everyList) => {
        requested.metrics.push(`${symbols.join(',')}${withLevel ? ' with level' : ''}${everyList ? ' from every list' : ''}`)
        return { metrics: { KO: { rsi: 55.5, fromHighPercent: -3.2, volumeRatio: 1.1, level: null, changePercent: 1, vsSma50Percent: 2, vsSma200Percent: 3 } }, pending: 1 }
      },
      settled: async () => undefined,
    },
    provider: {
      history: async (symbol) => historyOf(symbol),
      logoUrl: async () => null,
      news: async () => [],
      search: async (query) => {
        requested.search.push(query)
        return (over.search ?? (async () => [{ symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' }]))(query)
      },
      quotes: async (symbols) => {
        requested.quotes.push(symbols)
        const fallback = async (list: string[]) => list.map((symbol) => ({ symbol, price: 10, change: 1, changePercent: 10 }))
        return (over.quotes ?? fallback)(symbols)
      },
    },
    earnings: {
      get: async (symbol) => {
        requested.earnings.push(symbol)
        return { past: ['2026-11-02'], next: '2027-01-28', nextIsEstimate: false }
      },
      peek: (symbol) => (symbol === 'AAPL' ? { past: ['2026-11-02'], next: '2027-01-28', nextIsEstimate: false } : null),
      warm: async (symbols) => {
        requested.warmed.push(symbols)
      },
      pending: () => 2,
    },
    telegram: {
      status: async () => ({ connected: false, bot: null, linked: false }),
      connect: async (token) => {
        requested.telegram.push(`connect ${token}`)
        return { connected: true, bot: 'doji_alerts_bot', linked: false }
      },
      link: async () => ({ connected: true, bot: 'doji_alerts_bot', linked: true }),
      send: async () => true,
      chat: async () => null,
      test: async () => {
        requested.telegram.push('test')
      },
      disconnect: async () => ({ connected: false, bot: null, linked: false }),
      ...over.telegram,
    },
    ...(over.testPrices ? { testPrices: over.testPrices } : {}),
    ...(over.backup ? { backup: over.backup } : {}),
    ...(over.testYahoo ? { testYahoo: over.testYahoo } : {}),
    ...(over.google ? { google: over.google } : {}),
    ...(over.yahoo ? { yahoo: over.yahoo } : {}),
    backupKeys: {
      status: async () => backupStatus(requested.backupKeys),
      set: async (source, key) => {
        if (key === 'bad') throw Object.assign(new Error('invalid_key'), { name: 'BackupKeyError' })
        requested.backupKeys.set(source, key)
        return backupStatus(requested.backupKeys)
      },
      clear: async (source) => {
        requested.backupKeys.delete(source)
        return backupStatus(requested.backupKeys)
      },
      get: async (source) => requested.backupKeys.get(source) ?? null,
    },
    logos: {
      get: async (symbol) => {
        requested.logos.push(symbol)
        return symbol === 'SINLOGO' ? null : { bytes: Buffer.from('PNG'), contentType: 'image/png' }
      },
    },
    state: over.state ?? {
      read: async () => ({ ...DEFAULT_STATE, symbol: 'KO' }),
      save: async (state, baseRev) => {
        if (baseRev !== 1) return { ok: false, reason: 'conflict' }
        saved.push(state)
        return { ok: true, rev: 2 }
      },
    },
  })
  const call = (method: string, target: string, body?: unknown) => {
    const url = new URL(target, 'http://127.0.0.1')
    return api({ method, path: url.pathname, query: url.searchParams, body })
  }
  return { call, saved, requested }
}

const bodyOf = (result: ApiResult): unknown => ('body' in result ? result.body : undefined)

const failing = (kind: 'not_found' | 'rate_limited' | 'unavailable') => async () => {
  throw providerError(kind, kind)
}

test('Should return the history of a symbol', async () => {
  const { call, requested } = makeApi()
  const result = await call('GET', '/api/history?symbol=AAPL')
  expect(result.status).toBe(200)
  expect(bodyOf(result)).toEqual(historyOf('AAPL'))
  expect(requested.history).toEqual(['AAPL'])
})

test('Should accept symbols with dashes, dots and carets', async () => {
  const { call, requested } = makeApi()
  const statuses = await Promise.all(
    ['BRK-B', 'BF.B', '%5EGSPC'].map(async (symbol) => (await call('GET', `/api/history?symbol=${symbol}`)).status),
  )
  expect(statuses).toEqual([200, 200, 200])
  expect(requested.history).toEqual(['BRK-B', 'BF.B', '^GSPC'])
})

test('Should reject a missing or malformed symbol without asking for data', async () => {
  const { call, requested } = makeApi()
  const targets = [
    '/api/history',
    '/api/history?symbol=',
    '/api/history?symbol=../x',
    '/api/history?symbol=A%20B',
    '/api/history?symbol=ABCDEFGHIJKLMNOPQ',
    '/api/history?symbol=..',
    '/api/history?symbol=.AAPL',
  ]
  const results = await Promise.all(targets.map((target) => call('GET', target)))
  expect(results.map((result) => result.status)).toEqual([400, 400, 400, 400, 400, 400, 400])
  expect(bodyOf(results[0])).toEqual({ error: 'invalid_symbol' })
  expect(requested.history).toEqual([])
})

test('Should answer 404 for an unknown symbol', async () => {
  const { call } = makeApi({ getHistory: failing('not_found') })
  expect(await call('GET', '/api/history?symbol=NOEXISTE')).toEqual({ status: 404, body: { error: 'not_found' } })
})

test('Should answer 502 when the source is unavailable or rate limited', async () => {
  const unavailable = await makeApi({ getHistory: failing('unavailable') }).call('GET', '/api/history?symbol=AAPL')
  const limited = await makeApi({ getHistory: failing('rate_limited') }).call('GET', '/api/history?symbol=AAPL')
  expect(unavailable).toEqual({ status: 502, body: { error: 'unavailable' } })
  expect(limited).toEqual({ status: 502, body: { error: 'unavailable' } })
})

test('Should answer 500 for an unexpected failure', async () => {
  const { call } = makeApi({
    getHistory: async () => {
      throw new Error('disco lleno')
    },
  })
  expect(await call('GET', '/api/history?symbol=AAPL')).toEqual({ status: 500, body: { error: 'internal' } })
})

test('Should search symbols', async () => {
  const { call, requested } = makeApi()
  const result = await call('GET', '/api/search?q=apple%20inc')
  expect(result).toEqual({ status: 200, body: [{ symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' }] })
  expect(requested.search).toEqual(['apple inc'])
})

test('Should answer an empty list for a search without text', async () => {
  const { call, requested } = makeApi()
  expect(await call('GET', '/api/search')).toEqual({ status: 200, body: [] })
  expect(requested.search).toEqual([])
})

test('Should answer 502 when the search fails', async () => {
  const { call } = makeApi({ search: failing('unavailable') })
  expect(await call('GET', '/api/search?q=apple')).toEqual({ status: 502, body: { error: 'unavailable' } })
})

test('Should quote only well-formed symbols, in upper case', async () => {
  const { call, requested } = makeApi()
  const result = await call('GET', '/api/quotes?symbols=aapl,../x,BRK-B,,MSFT')
  expect(result.status).toBe(200)
  expect(requested.quotes).toEqual([['AAPL', 'BRK-B', 'MSFT']])
  expect(bodyOf(result)).toHaveLength(3)
})

test('Should answer an empty list without asking when no symbol is valid', async () => {
  const { call, requested } = makeApi()
  expect(await call('GET', '/api/quotes')).toEqual({ status: 200, body: [] })
  expect(await call('GET', '/api/quotes?symbols=../x')).toEqual({ status: 200, body: [] })
  expect(requested.quotes).toEqual([])
})

test('Should answer 502 when quotes fail', async () => {
  const { call } = makeApi({ quotes: failing('rate_limited') })
  expect(await call('GET', '/api/quotes?symbols=AAPL')).toEqual({ status: 502, body: { error: 'unavailable' } })
})

test('Should check imported symbols against Yahoo, trying each candidate in turn', async () => {
  const getHistory = async (symbol: string) => {
    if (symbol === 'MC.PA' || symbol === 'AAPL') return historyOf(symbol)
    throw providerError('not_found', 'unknown')
  }
  const { call, requested } = makeApi({ getHistory })
  const result = await call('GET', '/api/resolve?symbols=aapl,MC.AS|MC.PA,ZZZZ,../x')
  expect(result.status).toBe(200)
  expect(bodyOf(result)).toEqual({
    found: [historyOf('AAPL').info, historyOf('MC.PA').info, null, null],
  })
  expect(requested.history).toEqual(expect.arrayContaining(['AAPL', 'MC.AS', 'MC.PA', 'ZZZZ']))
  expect([...requested.notKept].sort()).toEqual([...requested.history].sort())
})

test('Should refuse to check too many symbols at once and answer 502 when Yahoo fails', async () => {
  const { call } = makeApi({ getHistory: failing('unavailable') })
  const many = Array.from({ length: 51 }, (_, index) => `S${index}`).join(',')
  expect(await call('GET', `/api/resolve?symbols=${many}`)).toEqual({ status: 400, body: { error: 'too_many_symbols' } })
  expect(await call('GET', '/api/resolve?symbols=AAPL')).toEqual({ status: 502, body: { error: 'unavailable' } })
})

test('Should return the logo of a symbol as an image', async () => {
  const { call, requested } = makeApi()
  const result = await call('GET', '/api/logo?symbol=BRK-B')
  expect(result).toEqual({ status: 200, image: { bytes: Buffer.from('PNG'), contentType: 'image/png' } })
  expect(requested.logos).toEqual(['BRK-B'])
})

test('Should answer 404 when a symbol has no logo', async () => {
  const { call } = makeApi()
  expect(await call('GET', '/api/logo?symbol=SINLOGO')).toEqual({ status: 404, body: { error: 'not_found' } })
})

test('Should reject a malformed symbol when asking for a logo', async () => {
  const { call, requested } = makeApi()
  expect(await call('GET', '/api/logo?symbol=../x')).toEqual({ status: 400, body: { error: 'invalid_symbol' } })
  expect(requested.logos).toEqual([])
})

test('Should return the saved state', async () => {
  const { call } = makeApi()
  expect(await call('GET', '/api/state')).toEqual({ status: 200, body: { ...DEFAULT_STATE, symbol: 'KO' } })
})

test('Should save a state', async () => {
  const { call, saved } = makeApi()
  const state: AppState = { ...DEFAULT_STATE, theme: 'light', symbol: 'MSFT' }
  expect(await call('PUT', '/api/state', state)).toEqual({ status: 200, body: { ok: true, rev: 2 } })
  expect(saved).toEqual([state])
})

test('Should answer 409 when the state changed since it was loaded', async () => {
  const { call, saved } = makeApi()
  const stale: AppState = { ...DEFAULT_STATE, rev: 5 }
  expect(await call('PUT', '/api/state', stale)).toEqual({ status: 409, body: { error: 'conflict' } })
  expect(saved).toEqual([])
})

test('Should refuse to save a body that is not a whole state', async () => {
  const { call, saved } = makeApi()
  const { rev: _rev, ...withoutRev } = DEFAULT_STATE
  const { lines: _lines, ...withoutLines } = DEFAULT_STATE
  const bodies = ['basura', {}, { theme: 'light', watchlist: [] }, withoutRev, withoutLines, { ...DEFAULT_STATE, watchlists: 'x' }]
  const results = await Promise.all(bodies.map((body) => call('PUT', '/api/state', body)))
  expect(results.map((result) => result.status)).toEqual([400, 400, 400, 400, 400, 400])
  expect(bodyOf(results[0])).toEqual({ error: 'invalid_state' })
  expect(saved).toEqual([])
})

test('Should answer 404 for an unknown route or method', async () => {
  const { call, saved } = makeApi()
  expect(await call('GET', '/api/nada')).toEqual({ status: 404, body: { error: 'not_found' } })
  expect(await call('POST', '/api/history?symbol=AAPL')).toEqual({ status: 404, body: { error: 'not_found' } })
  expect(await call('DELETE', '/api/state')).toEqual({ status: 404, body: { error: 'not_found' } })
  expect(saved).toEqual([])
})

test('Should read the path and query of a request', () => {
  const url = parseRequestUrl('/api/history?symbol=BRK-B')
  expect(url?.pathname).toBe('/api/history')
  expect(url?.searchParams.get('symbol')).toBe('BRK-B')
  expect(parseRequestUrl(undefined)?.pathname).toBe('/')
})

test('Should refuse a request target that is not a path instead of failing', () => {
  expect(parseRequestUrl('//')).toBe(null)
  expect(parseRequestUrl('//[')).toBe(null)
  expect(parseRequestUrl('http://[')).toBe(null)
})

test('Should only accept requests addressed to this machine', () => {
  expect(isLocalHost('127.0.0.1:4780')).toBe(true)
  expect(isLocalHost('localhost:5173')).toBe(true)
  expect(isLocalHost('localhost')).toBe(true)
  expect(isLocalHost('[::1]:4780')).toBe(true)
  expect(isLocalHost('evil.example.com:4780')).toBe(false)
  expect(isLocalHost('127.0.0.1.evil.example.com')).toBe(false)
  expect(isLocalHost(undefined)).toBe(false)
})

test('Should accept requests from the app itself, from the address bar and from tools', () => {
  expect(isOwnRequest('same-origin')).toBe(true)
  expect(isOwnRequest('none')).toBe(true)
  expect(isOwnRequest(undefined)).toBe(true)
})

test('Should refuse requests that other sites make', () => {
  expect(isOwnRequest('cross-site')).toBe(false)
  expect(isOwnRequest('same-site')).toBe(false)
  expect(isOwnRequest('')).toBe(false)
  expect(isOwnRequest(['same-origin', 'cross-site'])).toBe(false)
})

const drawn = {
  id: 'a',
  pane: 'price',
  timeframe: 'D',
  p1: { date: '2026-11-18', value: 10 },
  p2: { date: '2026-11-23', value: 12 },
  color: '#2962FF',
  width: 2,
  extendRight: false,
  pricedAt: '2020-08-31',
}

test('Should apply the changes it receives over the saved state', async () => {
  const { call, saved } = makeApi()
  const result = await call('PATCH', '/api/state', { rev: 1, changes: { theme: 'light', lines: { AAPL: [drawn] } } })
  expect(result).toEqual({ status: 200, body: { ok: true, rev: 2 } })
  expect(saved).toHaveLength(1)
  expect(saved[0].theme).toBe('light')
  expect(saved[0].symbol).toBe('KO')
  expect(saved[0].watchlists).toEqual(DEFAULT_STATE.watchlists)
  expect(saved[0].lines).toEqual({ AAPL: [drawn] })
})

test('Should refuse changes based on another revision', async () => {
  const { call, saved } = makeApi()
  const result = await call('PATCH', '/api/state', { rev: 5, changes: { theme: 'light' } })
  expect(result).toEqual({ status: 409, body: { error: 'conflict' } })
  expect(saved).toEqual([])
})

test('Should refuse changes that are not well formed', async () => {
  const { call, saved } = makeApi()
  const bodies = [
    null,
    'x',
    { changes: {} },
    { rev: 1 },
    { rev: 1.5, changes: {} },
    { rev: 1, changes: [] },
    { rev: 1, changes: { lines: [] } },
    { rev: 1, changes: { lines: { AAPL: 'x' } } },
    { rev: 1, changes: { notesBySymbol: 'x' } },
    { rev: 1, changes: { notesBySymbol: [] } },
    { rev: 1, changes: { notesBySymbol: { AAPL: 7 } } },
    { rev: 1, changes: { notesBySymbol: { AAPL: null } } },
  ]
  const results = await Promise.all(bodies.map((body) => call('PATCH', '/api/state', body)))
  expect(results.map((result) => result.status)).toEqual(bodies.map(() => 400))
  expect(saved).toEqual([])
})

test('Should keep the other notes when only those that changed come', async () => {
  const saved: AppState[] = []
  const { call } = makeApi({
    state: {
      read: async () => ({ ...DEFAULT_STATE, notes: { AAPL: 'cheap', KO: 'thesis' } }),
      save: async (state) => {
        saved.push(state)
        return { ok: true, rev: 2 }
      },
    },
  })
  await call('PATCH', '/api/state', { rev: 1, changes: { notesBySymbol: { KO: '', MSFT: 'cloud' } } })
  expect(saved[0].notes).toEqual({ AAPL: 'cheap', MSFT: 'cloud' })
})

test('Should clean the changes like any other state', async () => {
  const { call, saved } = makeApi()
  await call('PATCH', '/api/state', { rev: 1, changes: { theme: 'neon', intruso: true, lines: { AAPL: [{ id: 'roto' }] } } })
  expect(saved[0].theme).toBe(DEFAULT_STATE.theme)
  expect(saved[0].lines).toEqual({})
  expect('intruso' in saved[0]).toBe(false)
})

test('Should read a body only for the requests that write', () => {
  expect(expectsBody('PUT')).toBe(true)
  expect(expectsBody('PATCH')).toBe(true)
  expect(expectsBody('GET')).toBe(false)
})

test('Should return the kept copy of a history when asked for it', async () => {
  const { call, requested } = makeApi()
  const result = await call('GET', '/api/history?symbol=AAPL&cached=1')
  expect(result.status).toBe(200)
  expect(bodyOf(result)).toEqual(historyOf('AAPL'))
  expect(requested.kept).toEqual(['AAPL'])
  expect(requested.history).toEqual([])
})

test('Should give the earnings dates of a valid symbol and refuse an invalid one', async () => {
  const { call, requested } = makeApi()
  expect(await call('GET', '/api/earnings?symbol=AAPL')).toEqual({
    status: 200,
    body: { past: ['2026-11-02'], next: '2027-01-28', nextIsEstimate: false },
  })
  expect(await call('GET', '/api/earnings?symbol=../x')).toEqual({ status: 400, body: { error: 'invalid_symbol' } })
  expect(requested.earnings).toEqual(['AAPL'])
})

test('Should give the earnings it already has for many symbols, fetch the rest behind and say how many are left', async () => {
  const { call, requested } = makeApi()
  expect(await call('GET', '/api/earnings/calendar?symbols=AAPL,msft,../x')).toEqual({
    status: 200,
    body: { earnings: { AAPL: { past: ['2026-11-02'], next: '2027-01-28', nextIsEstimate: false } }, pending: 2 },
  })
  expect(requested.warmed).toEqual([['AAPL', 'MSFT']])
  expect(await call('GET', '/api/earnings/calendar?symbols=')).toEqual({ status: 200, body: { earnings: {}, pending: 2 } })
})


test('Should give the watchlist columns of many symbols and say how many are still loading', async () => {
  const { call, requested } = makeApi()
  expect(await call('GET', '/api/watchlist/metrics?symbols=KO,pep,../x&level=1')).toEqual({
    status: 200,
    body: { metrics: { KO: { rsi: 55.5, fromHighPercent: -3.2, volumeRatio: 1.1, level: null, changePercent: 1, vsSma50Percent: 2, vsSma200Percent: 3 } }, pending: 1 },
  })
  await call('GET', '/api/watchlist/metrics?symbols=KO')
  await call('GET', '/api/watchlist/metrics?symbols=KO&all=1')
  expect(requested.metrics).toEqual(['KO,PEP with level', 'KO', 'KO from every list'])
  expect(await call('GET', '/api/watchlist/metrics?symbols=')).toEqual({ status: 200, body: { metrics: {}, pending: 0 } })
})

test('Should give the headlines of a symbol', async () => {
  const { call } = makeApi()
  expect(await call('GET', '/api/news?symbol=AAPL')).toEqual({
    status: 200,
    body: [{ id: 'n1', title: 'AAPL news', publisher: 'Reuters', time: 1, url: 'https://example.com/n1' }],
  })
  expect((await call('GET', '/api/news?symbol=ZZZZ')).status).toBe(502)
  expect(await call('GET', '/api/news?symbol=../x')).toEqual({ status: 400, body: { error: 'invalid_symbol' } })
})

test('Should give the sheet of a company and say when Yahoo has none', async () => {
  const { call } = makeApi()
  expect(await call('GET', '/api/profile?symbol=AAPL')).toEqual({ status: 200, body: { ...EMPTY_PROFILE, name: 'AAPL Inc.' } })
  expect(await call('GET', '/api/profile?symbol=ZZZZ')).toEqual({ status: 404, body: { error: 'not_found' } })
  expect(await call('GET', '/api/profile?symbol=../x')).toEqual({ status: 400, body: { error: 'invalid_symbol' } })
})

test('Should connect the Telegram bot, link its chat, send a test and disconnect it', async () => {
  const { call, requested } = makeApi()
  expect(await call('GET', '/api/telegram')).toEqual({ status: 200, body: { connected: false, bot: null, linked: false } })
  expect(await call('PUT', '/api/telegram', { token: 'abc' })).toEqual({ status: 200, body: { connected: true, bot: 'doji_alerts_bot', linked: false } })
  expect(await call('POST', '/api/telegram/link')).toEqual({ status: 200, body: { connected: true, bot: 'doji_alerts_bot', linked: true } })
  expect(await call('POST', '/api/telegram/test')).toEqual({ status: 200, body: { ok: true } })
  expect(await call('DELETE', '/api/telegram')).toEqual({ status: 200, body: { connected: false, bot: null, linked: false } })
  expect(requested.telegram).toEqual(['connect abc', 'test'])
  expect(await call('PUT', '/api/telegram', { token: 7 })).toEqual({ status: 400, body: { error: 'invalid_token' } })
})

test('Should tell why Telegram could not do what was asked', async () => {
  const { call } = makeApi({
    telegram: {
      connect: async () => Promise.reject(telegramFailure('invalid_token')),
      link: async () => Promise.reject(telegramFailure('no_message')),
      test: async () => Promise.reject(telegramFailure('unavailable')),
    },
  })
  expect(isTelegramError(telegramFailure('unavailable'))).toBe(true)
  expect(isTelegramError(Object.assign(new Error('unavailable'), { kind: 'unavailable' }))).toBe(false)
  expect(await call('PUT', '/api/telegram', { token: 'abc' })).toEqual({ status: 400, body: { error: 'invalid_token' } })
  expect(await call('POST', '/api/telegram/link')).toEqual({ status: 409, body: { error: 'no_message' } })
  expect(await call('POST', '/api/telegram/test')).toEqual({ status: 502, body: { error: 'unavailable' } })
})

test('Should take test prices only when the server was started for tests', async () => {
  const fed: Record<string, number>[] = []
  const { call } = makeApi({
    testPrices: async (prices) => {
      fed.push(prices)
      return []
    },
  })
  expect(await call('PUT', '/api/test/prices', { AAPL: 190.5, bad: 'x' })).toEqual({ status: 200, body: { fired: [] } })
  expect(fed).toEqual([{ AAPL: 190.5 }])
  expect((await makeApi().call('PUT', '/api/test/prices', { AAPL: 1 })).status).toBe(404)
})

test('Should serve the history through the backup when there is one', async () => {
  const served: string[] = []
  const { call } = makeApi({
    backup: {
      serve: async (symbol, primary) => {
        served.push(symbol)
        return { ...(await primary()), source: 'Twelve Data' }
      },
    },
  })
  expect(bodyOf(await call('GET', '/api/history?symbol=AAPL'))).toMatchObject({ source: 'Twelve Data' })
  expect(served).toEqual(['AAPL'])
})

const withKeys = (...configured: BackupSourceId[]) => backupStatus(new Map(configured.map((source) => [source, 'x'])))

test('Should keep the key of each backup source without ever handing it back', async () => {
  const { call, requested } = makeApi()
  expect(await call('GET', '/api/backup')).toEqual({ status: 200, body: withKeys() })
  const saved = await call('PUT', '/api/backup', { source: 'finnhub', key: 'abcdef0123456789' })
  expect(saved).toEqual({ status: 200, body: withKeys('finnhub') })
  await call('PUT', '/api/backup', { source: 'alphaVantage', key: '0123456789abcdef' })
  const status = await call('GET', '/api/backup')
  expect(status).toEqual({ status: 200, body: withKeys('alphaVantage', 'finnhub') })
  expect(JSON.stringify([saved, status])).not.toMatch(/abcdef0123456789|0123456789abcdef/)
  expect(await call('DELETE', '/api/backup?source=finnhub')).toEqual({ status: 200, body: withKeys('alphaVantage') })
  expect([...requested.backupKeys.keys()]).toEqual(['alphaVantage'])
})

test('Should refuse a bad key and a backup source it does not have', async () => {
  const { call, requested } = makeApi()
  expect(await call('PUT', '/api/backup', { source: 'finnhub', key: 'bad' })).toEqual({ status: 400, body: { error: 'invalid_key' } })
  expect(await call('PUT', '/api/backup', { source: 'finnhub' })).toEqual({ status: 400, body: { error: 'invalid_key' } })
  for (const body of [{ key: 'abcdef0123456789' }, { source: 'stooq', key: 'abcdef0123456789' }, null]) {
    expect(await call('PUT', '/api/backup', body)).toEqual({ status: 400, body: { error: 'invalid_source' } })
  }
  expect(await call('DELETE', '/api/backup')).toEqual({ status: 400, body: { error: 'invalid_source' } })
  expect(await call('DELETE', '/api/backup?source=key')).toEqual({ status: 400, body: { error: 'invalid_source' } })
  expect(requested.backupKeys.size).toBe(0)
})

test('Should let the tests take Yahoo down, histories and quotes apart, only when the test hooks are on', async () => {
  const outages: { down: boolean; quotesDown: boolean }[] = []
  expect((await makeApi().call('PUT', '/api/test/yahoo', { down: true })).status).toBe(404)
  const { call } = makeApi({ testYahoo: (outage) => void outages.push(outage) })
  expect(await call('PUT', '/api/test/yahoo', { down: true })).toEqual({ status: 200, body: { down: true, quotesDown: false } })
  expect(await call('PUT', '/api/test/yahoo', { quotesDown: true })).toEqual({ status: 200, body: { down: false, quotesDown: true } })
  expect(outages).toEqual([
    { down: true, quotesDown: false },
    { down: false, quotesDown: true },
  ])
})

test('Should tell whether Yahoo answers, and have no such answer without a way to know', async () => {
  expect(await makeApi().call('GET', '/api/yahoo')).toEqual({ status: 404, body: { error: 'not_found' } })
  const { call } = makeApi({ yahoo: async () => ({ answering: false, backup: true }) })
  expect(await call('GET', '/api/yahoo')).toEqual({ status: 200, body: { answering: false, backup: true } })
})

const GOOGLE_STATUS: GoogleStatus = {
  configured: true,
  email: 'ana@example.com',
  sync: 'idle',
  signInUrl: null,
  lastSyncAt: '2026-11-27T12:00:00.000Z',
  choice: null,
  replacedRev: null,
  replaced: null,
  replacedAt: null,
  otherDoji: null,
}

const fakeGoogle = (over: Partial<GoogleSync> = {}) => {
  const asked: string[] = []
  const answer = (what: string) => async () => {
    asked.push(what)
    return GOOGLE_STATUS
  }
  const google: GoogleSync = {
    status: answer('status'),
    signIn: async () => {
      asked.push('sign in')
      return { url: 'https://accounts.example/sign-in' }
    },
    finishSignIn: async () => undefined,
    takeArrival: () => {
      asked.push('arrival')
      return null
    },
    syncNow: answer('sync'),
    choose: async (keep, shown) => answer(`keep ${keep} of ${shown}`)(),
    signOut: answer('sign out'),
    revokeAccess: answer('revoke'),
    cancelSignIn: answer('cancel sign in'),
    localChanged: () => undefined,
    beforeSave: async () => undefined,
    freshen: () => undefined,
    lookNow: async () => false,
    start: async () => undefined,
    stop: () => undefined,
    ...over,
  }
  return { google, asked }
}

test('Should say how Google Drive stands, sign in, sync, choose and sign out', async () => {
  const { google, asked } = fakeGoogle()
  const { call } = makeApi({ google })
  expect(await call('GET', '/api/google')).toEqual({ status: 200, body: GOOGLE_STATUS })
  expect(await call('POST', '/api/google/sign-in')).toEqual({ status: 200, body: { url: 'https://accounts.example/sign-in' } })
  expect(await call('POST', '/api/google/sync')).toEqual({ status: 200, body: GOOGLE_STATUS })
  expect(await call('PUT', '/api/google/choice', { keep: 'local', choice: 'copy-1' })).toEqual({ status: 200, body: GOOGLE_STATUS })
  expect(await call('PUT', '/api/google/choice', { keep: 'drive', choice: 'copy-2' })).toEqual({ status: 200, body: GOOGLE_STATUS })
  expect(await call('DELETE', '/api/google/sign-in')).toEqual({ status: 200, body: GOOGLE_STATUS })
  expect(await call('DELETE', '/api/google')).toEqual({ status: 200, body: GOOGLE_STATUS })
  expect(asked).toEqual(['status', 'sign in', 'sync', 'keep local of copy-1', 'keep drive of copy-2', 'cancel sign in', 'sign out'])
  expect(expectsBody('PUT')).toBe(true)
})

test('Should revoke the access of doji to Google, apart from signing out of this computer', async () => {
  const { google, asked } = fakeGoogle()
  const { call } = makeApi({ google })
  expect(await call('POST', '/api/google/revoke')).toEqual({ status: 200, body: GOOGLE_STATUS })
  expect(asked).toEqual(['revoke'])
})

test('Should say when Google could not be told to revoke the access', async () => {
  const { google } = fakeGoogle({
    revokeAccess: async () => {
      throw googleError('offline')
    },
  })
  expect(await makeApi({ google }).call('POST', '/api/google/revoke')).toEqual({ status: 502, body: { error: 'offline' } })
})

test('Should not revoke anything without Google', async () => {
  expect(await makeApi().call('POST', '/api/google/revoke')).toEqual({ status: 404, body: { error: 'not_found' } })
})

test('Should refuse to choose anything but this computer or Drive, about a copy it names', async () => {
  const { google, asked } = fakeGoogle()
  const { call } = makeApi({ google })
  const bodies = [null, 'drive', {}, { keep: 'both', choice: 'copy-1' }, { keep: 1, choice: 'copy-1' }, { keep: 'drive' }, { keep: 'local', choice: 7 }]
  const results = await Promise.all(bodies.map((body) => call('PUT', '/api/google/choice', body)))
  expect(results).toEqual(bodies.map(() => ({ status: 400, body: { error: 'invalid_choice' } })))
  expect(asked).toEqual([])
})

test.each([
  ['not_configured', 409],
  ['invalid_state', 400],
  ['denied', 400],
  ['expired', 409],
  ['offline', 502],
  ['unavailable', 502],
] as const)('Should answer a %s failure of Google with %i', async (kind, status) => {
  const { google } = fakeGoogle({
    signIn: async () => {
      throw googleError(kind)
    },
  })
  expect(await makeApi({ google }).call('POST', '/api/google/sign-in')).toEqual({ status, body: { error: kind } })
})

test('Should tell who has just signed in to Google once, and only to a request that changes things', async () => {
  let arrived: string | null = 'ana@example.com'
  const { google } = fakeGoogle({
    takeArrival: () => {
      const email = arrived
      arrived = null
      return email
    },
  })
  const { call } = makeApi({ google })
  // A read must not spend it.
  expect(await call('GET', '/api/google/arrival')).toEqual({ status: 404, body: { error: 'not_found' } })
  expect(await call('POST', '/api/google/arrival')).toEqual({ status: 200, body: { email: 'ana@example.com' } })
  expect(await call('POST', '/api/google/arrival')).toEqual({ status: 200, body: { email: null } })
})

test('Should have no Google routes when doji runs without Google', async () => {
  const { call } = makeApi()
  const results = await Promise.all([
    call('GET', '/api/google'),
    call('POST', '/api/google/sign-in'),
    call('POST', '/api/google/sync'),
    call('PUT', '/api/google/choice', { keep: 'local', choice: 'copy-1' }),
    call('DELETE', '/api/google'),
    call('DELETE', '/api/google/sign-in'),
    call('POST', '/api/google/arrival'),
  ])
  expect(results).toEqual(results.map(() => ({ status: 404, body: { error: 'not_found' } })))
})

// A store that writes whatever it is given, whose first write can be held back as a wait for Google Drive does.
const keptState = () => {
  const box = { state: { ...DEFAULT_STATE, symbol: 'KO' } as AppState, held: null as Promise<void> | null, fails: false }
  const asked: { baseRev: number; by: unknown }[] = []
  const store: StateStore = {
    read: async () => box.state,
    save: async (state, baseRev, by) => {
      asked.push({ baseRev, by })
      const wait = box.held
      box.held = null
      await wait
      if (box.fails) {
        box.fails = false
        throw new Error('disk full')
      }
      box.state = { ...state, rev: box.state.rev + 1 }
      return { ok: true, rev: box.state.rev }
    },
  }
  const hold = () => {
    let open: () => void = () => undefined
    box.held = new Promise<void>((done) => (open = done))
    return () => open()
  }
  return { box, asked, hold, ...makeApi({ state: store }) }
}

const savedAs = (rev: number) => ({ status: 200, body: { ok: true, rev } })

const whole = { ...DEFAULT_STATE, symbol: 'MSFT', rev: 7 }
const changed = { rev: 7, changes: { theme: 'light' } }

test.each([
  ['PUT', whole],
  ['PATCH', changed],
])('Should tell the store which page a %s comes from and which of its sends it is', async (method, body) => {
  const { call, box, asked } = keptState()
  expect(await call(method, '/api/state', { ...body, page: 'p'.repeat(64), seq: 2 })).toEqual(savedAs(2))
  expect(asked).toEqual([{ baseRev: 7, by: { page: 'p'.repeat(64), seq: 2 } }])
  expect(box.state).not.toHaveProperty('page')
  expect(box.state).not.toHaveProperty('seq')
})

test.each([
  ['no page', { seq: 1 }],
  ['an empty page', { page: '', seq: 1 }],
  ['a page too long', { page: 'p'.repeat(65), seq: 1 }],
  ['a page that is no text', { page: 7, seq: 1 }],
  ['no send number', { page: 'tab' }],
  ['a send number of zero', { page: 'tab', seq: 0 }],
  ['a send number with decimals', { page: 'tab', seq: 1.5 }],
  ['a send number as text', { page: 'tab', seq: '1' }],
  ['a send number too large to count', { page: 'tab', seq: 2 ** 53 }],
])('Should save for no page in particular a request with %s', async (_name, by) => {
  const { call, asked } = keptState()
  await call('PUT', '/api/state', { ...whole, ...by })
  await call('PATCH', '/api/state', { ...changed, ...by })
  expect(asked).toEqual([
    { baseRev: 7, by: undefined },
    { baseRev: 7, by: undefined },
  ])
})

test('Should apply changes over what the saves received before them leave', async () => {
  const { call, box, hold } = keptState()
  const open = hold()
  const one = call('PUT', '/api/state', { ...DEFAULT_STATE, rev: 1, holdings: { KO: { quantity: 2, price: 50 } } })
  const two = call('PATCH', '/api/state', { rev: 1, changes: { theme: 'light' } })
  open()
  expect(await Promise.all([one, two])).toEqual([savedAs(2), savedAs(3)])
  expect(box.state).toMatchObject({ theme: 'light', holdings: { KO: { quantity: 2, price: 50 } } })
})

test('Should keep nothing of a save once it is answered', async () => {
  // A weak reference tells whether anything still holds a result, once the memory has been collected.
  setFlagsFromString('--expose-gc')
  const collect = runInNewContext('gc') as () => void
  const results: WeakRef<SaveOutcome>[] = []
  const { call } = makeApi({
    state: {
      read: async () => DEFAULT_STATE,
      save: async () => {
        const outcome: SaveOutcome = { ok: true, rev: 2 }
        results.push(new WeakRef(outcome))
        return outcome
      },
    },
  })
  await call('PUT', '/api/state', DEFAULT_STATE)
  await call('PATCH', '/api/state', { rev: 1, changes: { theme: 'light' } })
  await call('PUT', '/api/state', DEFAULT_STATE)
  // A weak reference keeps its target until the task that made it ends.
  await new Promise((done) => setTimeout(done, 0))
  collect()
  expect(results.map((result) => result.deref())).toEqual([undefined, undefined, undefined])
})

test('Should still apply changes after a save received before them failed', async () => {
  const { call, box, hold } = keptState()
  const open = hold()
  box.fails = true
  const one = call('PUT', '/api/state', { ...DEFAULT_STATE, rev: 1 })
  const two = call('PATCH', '/api/state', { rev: 1, changes: { theme: 'light' } })
  open()
  expect(await one).toEqual({ status: 500, body: { error: 'internal' } })
  expect(await two).toEqual(savedAs(2))
})

test('Should answer a read of the state only once the saves already received are written', async () => {
  const { call, hold } = keptState()
  const open = hold()
  const one = call('PUT', '/api/state', { ...DEFAULT_STATE, symbol: 'MSFT', rev: 1 })
  const two = call('PATCH', '/api/state', { rev: 1, changes: { symbol: 'NVDA' } })
  let answer: ApiResult | null = null
  const reading = call('GET', '/api/state').then((result) => (answer = result))
  await new Promise((done) => setTimeout(done, 0))
  expect(answer).toBeNull()
  open()
  await Promise.all([one, two, reading])
  expect(answer).toMatchObject({ status: 200, body: { symbol: 'NVDA', rev: 3 } })
})

test('Should still answer a read of the state after a save that failed', async () => {
  let fail: () => void = () => undefined
  const { call } = makeApi({
    state: {
      read: async () => DEFAULT_STATE,
      save: () => new Promise((_done, reject) => (fail = () => reject(new Error('disk full')))),
    },
  })
  const saving = call('PUT', '/api/state', DEFAULT_STATE)
  const reading = call('GET', '/api/state')
  fail()
  expect(await saving).toEqual({ status: 500, body: { error: 'internal' } })
  expect(await reading).toEqual({ status: 200, body: DEFAULT_STATE })
})

const PROBLEM: StateProblem = { id: 'p1', kind: 'parts', parts: ['lines'] }

const unreadable = (repair?: LocalStateFile['repair']): StateStore & Partial<Pick<LocalStateFile, 'repair'>> => {
  const refuse = async (): Promise<never> => {
    throw unreadableState(PROBLEM, { ...DEFAULT_STATE, notes: { KO: 'private' } })
  }
  return { read: refuse, save: refuse, ...(repair ? { repair } : {}) }
}

test.each<[string, unknown]>([
  ['GET', null],
  ['PUT', { ...DEFAULT_STATE, rev: 1 }],
  ['PATCH', { rev: 1, changes: { theme: 'light' } }],
])('Should answer a %s of settings it cannot read with what is wrong, and nothing of them', async (method, body) => {
  const { call } = makeApi({ state: unreadable() })
  expect(await call(method, '/api/state', body)).toEqual({ status: 500, body: { error: 'unreadable_state', problem: PROBLEM } })
})

test('Should go on with settings it cannot read when told which problem it is about', async () => {
  const asked: string[] = []
  const repair = async (id: string) => {
    asked.push(id)
    return id === 'p1'
  }
  const { call } = makeApi({ state: unreadable(repair) })
  expect(await call('PUT', '/api/state/repair', { problem: 'p1' })).toEqual({ status: 200, body: { ok: true } })
  expect(await call('PUT', '/api/state/repair', { problem: 'p0' })).toEqual({ status: 409, body: { error: 'conflict' } })
  expect(asked).toEqual(['p1', 'p0'])
})

test.each([null, {}, { problem: 1 }, 'p1'])('Should refuse to go on when the answer is %j', async (body) => {
  const asked: string[] = []
  const { call } = makeApi({ state: unreadable(async (id) => asked.push(id) > 0) })
  expect(await call('PUT', '/api/state/repair', body)).toEqual({ status: 400, body: { error: 'invalid_problem' } })
  expect(asked).toEqual([])
})

test('Should offer no way to go on over a store that has none, and say when it fails', async () => {
  const none = makeApi({ state: unreadable() })
  expect(await none.call('PUT', '/api/state/repair', { problem: 'p1' })).toEqual({ status: 404, body: { error: 'not_found' } })
  const failing = makeApi({
    state: unreadable(async () => {
      throw new Error('disk full')
    }),
  })
  expect(await failing.call('PUT', '/api/state/repair', { problem: 'p1' })).toEqual({ status: 500, body: { error: 'internal' } })
})
