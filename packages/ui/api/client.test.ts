import { afterEach, expect, test, vi } from 'vitest'
import { translator } from '../../shared/i18n/translate'
import { type AppState, DEFAULT_STATE, type TrendLine } from '../../shared/types'
import { googleReloadNotice as reloadNotice } from './client'
import { createHttpClient } from './httpClient'

const { getState, getHistory, getKeptHistory, getWatchMetrics, putState, repairState, resolveSymbols, google: googleApi } = createHttpClient()

const googleReloadNotice = async (rev: number, since: number, refused: boolean) => {
  const notice = await reloadNotice(googleApi, rev, since, refused)
  return notice && { text: translator('en')(notice.message.key, notice.message.values), rev: notice.rev }
}

const reply = (status: number, body: unknown) =>
  vi.fn(async () => ({ ok: status >= 200 && status < 300, status, json: async () => body }))

afterEach(() => {
  vi.unstubAllGlobals()
})

test('Should report the new revision when the state is saved', async () => {
  const fetchMock = reply(200, { ok: true, rev: 8 })
  vi.stubGlobal('fetch', fetchMock)
  expect(await putState({ ...DEFAULT_STATE, rev: 7 })).toEqual({ kind: 'saved', rev: 8 })
  const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(path).toBe('/api/state')
  expect(init.method).toBe('PUT')
  expect(JSON.parse(init.body as string).rev).toBe(7)
  expect(init.keepalive).toBe(false)
})

test('Should report a conflict when the server has a newer state', async () => {
  vi.stubGlobal('fetch', reply(409, { error: 'conflict' }))
  expect(await putState(DEFAULT_STATE)).toEqual({ kind: 'conflict' })
})

test('Should report a failure for any other answer', async () => {
  vi.stubGlobal('fetch', reply(400, { error: 'invalid_state' }))
  expect(await putState(DEFAULT_STATE)).toEqual({ kind: 'failed' })
  vi.stubGlobal('fetch', reply(500, null))
  expect(await putState(DEFAULT_STATE)).toEqual({ kind: 'failed' })
  vi.stubGlobal('fetch', reply(200, { ok: true }))
  expect(await putState(DEFAULT_STATE)).toEqual({ kind: 'failed' })
})

test('Should report a failure when the server cannot be reached', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }),
  )
  expect(await putState(DEFAULT_STATE, true)).toEqual({ kind: 'failed' })
})

const line = (id: string): TrendLine => ({
  id,
  pane: 'price',
  timeframe: 'D',
  p1: { date: '2026-11-18', value: 10 },
  p2: { date: '2026-11-23', value: 12 },
  color: '#2962FF',
  width: 2,
  extendRight: false,
  pricedAt: '2020-08-31',
})

const heavy: AppState = {
  ...DEFAULT_STATE,
  rev: 7,
  lines: { AAPL: Array.from({ length: 400 }, (_, index) => line(`linea-${index}`)) },
}

const sentBy = async (state: AppState, keepalive: boolean, bases: AppState[]) => {
  const fetchMock = reply(200, { ok: true, rev: 8 })
  vi.stubGlobal('fetch', fetchMock)
  const result = await putState(state, keepalive, bases)
  const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  return { result, path, method: init.method, body: JSON.parse(init.body as string) as Record<string, unknown>, init }
}

test('Should send only the changes when the whole state is too big to outlive the page', async () => {
  const sent = await sentBy({ ...heavy, theme: 'light' }, true, [heavy])
  expect(sent.path).toBe('/api/state')
  expect(sent.method).toBe('PATCH')
  expect(sent.body).toEqual({ rev: 7, changes: { theme: 'light' } })
  expect(sent.init.keepalive).toBe(true)
  expect(sent.result).toEqual({ kind: 'saved', rev: 8 })
})

test('Should send the whole state when it is small enough to outlive the page', async () => {
  const light: AppState = { ...DEFAULT_STATE, rev: 7 }
  const sent = await sentBy({ ...light, theme: 'light' }, true, [light])
  expect(sent.method).toBe('PUT')
  expect(sent.body.theme).toBe('light')
  expect(sent.body.watchlists).toEqual(DEFAULT_STATE.watchlists)
})

test('Should send the whole state while the page stays open, whatever its size', async () => {
  const sent = await sentBy({ ...heavy, theme: 'light' }, false, [heavy])
  expect(sent.method).toBe('PUT')
  expect(sent.body.lines).toEqual(heavy.lines)
})

test('Should send the changes since every state the server may hold', async () => {
  const sent = await sentBy({ ...heavy, timeframe: 'W' }, true, [heavy, { ...heavy, theme: 'light' }])
  expect(sent.body).toEqual({ rev: 7, changes: { theme: heavy.theme, timeframe: 'W' } })
})

test.each([
  ['whole', { ...DEFAULT_STATE, rev: 7 }, 'PUT'],
  ['as changes', heavy, 'PATCH'],
])('Should say which page a save comes from and which of its sends it is, sent %s', async (_name, state, method) => {
  const fetchMock = reply(200, { ok: true, rev: 8 })
  vi.stubGlobal('fetch', fetchMock)
  await putState({ ...state, theme: 'light' }, true, [state], { page: 'tab', seq: 2 })
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect(init.method).toBe(method)
  expect(JSON.parse(init.body as string)).toMatchObject({ rev: 7, page: 'tab', seq: 2 })
})

test('Should send the whole state when it does not know what the server has', async () => {
  const sent = await sentBy({ ...heavy, theme: 'light' }, true, [])
  expect(sent.method).toBe('PUT')
  expect(sent.init.keepalive).toBe(false)
})

test('Should not ask a save to outlive the page when even its changes are too big, as the browser would refuse it', async () => {
  const widened: AppState = { ...heavy, lines: { AAPL: heavy.lines.AAPL.map((drawn) => ({ ...drawn, width: 3 })) } }
  const sent = await sentBy(widened, true, [heavy])
  expect(sent.method).toBe('PATCH')
  expect(sent.init.keepalive).toBe(false)
  expect(sent.result).toEqual({ kind: 'saved', rev: 8 })
})

test('Should ask for the kept copy of a history without waiting for the source', async () => {
  const fetchMock = reply(200, { info: { symbol: 'BRK-B' } })
  vi.stubGlobal('fetch', fetchMock)
  await getKeptHistory('BRK-B')
  await getHistory('BRK-B')
  expect(fetchMock.mock.calls.map((call) => (call as unknown as [string])[0])).toEqual([
    '/api/history?symbol=BRK-B&cached=1',
    '/api/history?symbol=BRK-B',
  ])
})

test('Should ask for the columns of a long list in batches the server takes and join the answers', async () => {
  const symbols = Array.from({ length: 250 }, (_, index) => `S${index}`)
  const fetchMock = vi.fn(async (url: string) => {
    const asked = (new URL(url, 'http://doji').searchParams.get('symbols') ?? '').split(',')
    const metrics = Object.fromEntries(asked.slice(0, 1).map((symbol) => [symbol, { rsi: 50 }]))
    return { ok: true, status: 200, json: async () => ({ metrics, pending: asked.length }) }
  })
  vi.stubGlobal('fetch', fetchMock)
  const answer = await getWatchMetrics(symbols, true, true)
  const urls = fetchMock.mock.calls.map((call) => new URL((call as unknown as [string])[0], 'http://doji'))
  expect(urls.map((url) => (url.searchParams.get('symbols') ?? '').split(',').length)).toEqual([200, 50])
  expect(urls.every((url) => url.searchParams.get('level') === '1' && url.searchParams.get('all') === '1')).toBe(true)
  expect(Object.keys(answer.metrics)).toEqual(['S0', 'S200'])
  expect(answer.pending).toBe(250)
})

test('Should send each group of candidates to be checked and return what Yahoo knows', async () => {
  const apple = { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' }
  const fetchMock = reply(200, { found: [apple, null] })
  vi.stubGlobal('fetch', fetchMock)
  expect(await resolveSymbols([['AAPL'], ['MC.PA', 'MC.AS']])).toEqual([apple, null])
  const url = (fetchMock.mock.calls[0] as unknown as [string])[0]
  expect(new URL(url, 'http://doji').searchParams.get('symbols')).toBe('AAPL,MC.PA|MC.AS')
})

test('Should ask the server about Google Drive and tell it what to do', async () => {
  const fetchMock = reply(200, { url: 'https://accounts.example/sign-in' })
  vi.stubGlobal('fetch', fetchMock)
  await googleApi.status()
  expect(await googleApi.signIn()).toEqual({ url: 'https://accounts.example/sign-in' })
  await googleApi.syncNow()
  await googleApi.choose('drive', 'copy-1')
  await googleApi.signOut()
  await googleApi.revokeAccess()
  await googleApi.arrival()
  const calls = fetchMock.mock.calls as unknown as [string, RequestInit | undefined][]
  expect(calls.map(([path, init]) => `${init?.method ?? 'GET'} ${path}`)).toEqual([
    'GET /api/google',
    'POST /api/google/sign-in',
    'POST /api/google/sync',
    'PUT /api/google/choice',
    'DELETE /api/google',
    'POST /api/google/revoke',
    'POST /api/google/arrival',
  ])
  expect(calls[3][1]).toMatchObject({ headers: { 'Content-Type': 'application/json' }, body: '{"keep":"drive","choice":"copy-1"}' })
})

test.each([
  ['the settings loaded are the copy of Drive', 8, 7],
  ['a change was saved on top of the copy before it was seen', 9, 7],
  ['much changed since the settings were last seen', 20, 1],
])('Should say that Drive replaced the settings when %s', async (_name, rev, since) => {
  vi.stubGlobal('fetch', reply(200, { replacedRev: 8 }))
  expect(await googleReloadNotice(rev, since, false)).toEqual({ text: 'Your settings were replaced by the copy in Google Drive.', rev: 8 })
})

test.each([
  [false, 'Your settings were merged with the changes in Google Drive.'],
  [true, 'Merged with Google Drive. Last change not saved.'],
])('Should say that the settings were merged with Drive, with a change refused: %s', async (refused, text) => {
  vi.stubGlobal('fetch', reply(200, { replacedRev: 8, replaced: 'merge' }))
  expect(await googleReloadNotice(8, 7, refused)).toEqual({ text, rev: 8 })
})

test('Should say in a shorter way that Drive replaced the settings and a change was lost', async () => {
  vi.stubGlobal('fetch', reply(200, { replacedRev: 8 }))
  expect(await googleReloadNotice(8, 7, true)).toEqual({ text: 'Replaced by Google Drive. Last change not saved.', rev: 8 })
})

test.each([
  ['the copy of Drive was already seen', 8, 9, 8],
  ['the settings loaded are from before the replacement', 8, 7, 6],
  ['Drive replaced nothing', null, 9, 1],
])('Should say nothing about a reload when %s', async (_name, replacedRev, rev, since) => {
  vi.stubGlobal('fetch', reply(200, { replacedRev }))
  expect(await googleReloadNotice(rev, since, false)).toBeNull()
})

test('Should say nothing about a reload when it cannot ask', async () => {
  vi.stubGlobal('fetch', reply(404, { error: 'not_found' }))
  expect(await googleReloadNotice(8, 7, true)).toBeNull()
})

const PROBLEM = { id: 'p1', kind: 'parts', parts: ['lines'] }

test('Should say with an error what doji cannot read of its settings', async () => {
  vi.stubGlobal('fetch', reply(500, { error: 'unreadable_state', problem: PROBLEM }))
  await expect(getState()).rejects.toMatchObject({ code: 'unreadable_state', problem: PROBLEM })
  vi.stubGlobal('fetch', reply(500, { error: 'internal', problem: PROBLEM }))
  expect(await getState().catch((error: object) => 'problem' in error)).toBe(false)
})

test('Should tell apart a save that failed over settings doji cannot read', async () => {
  vi.stubGlobal('fetch', reply(500, { error: 'unreadable_state', problem: PROBLEM }))
  expect(await putState(DEFAULT_STATE)).toEqual({ kind: 'failed', unreadable: true })
  vi.stubGlobal('fetch', reply(500, { error: 'internal' }))
  expect(await putState(DEFAULT_STATE)).toStrictEqual({ kind: 'failed' })
})

test('Should tell doji to go on, about the problem it showed', async () => {
  const fetchMock = reply(200, { ok: true })
  vi.stubGlobal('fetch', fetchMock)
  await repairState('p1')
  const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
  expect([path, init.method, init.body]).toEqual(['/api/state/repair', 'PUT', '{"problem":"p1"}'])
  vi.stubGlobal('fetch', reply(409, { error: 'conflict' }))
  await expect(repairState('p1')).rejects.toMatchObject({ code: 'conflict' })
})

test.each([
  [false, 'Unreadable settings were replaced by the copy in Google Drive.'],
  [true, 'Restored from Google Drive. Last change not saved.'],
])('Should say that Drive brought back settings that could not be read (refused: %s)', async (refused, text) => {
  vi.stubGlobal('fetch', reply(200, { replacedRev: 8, replaced: 'restored' }))
  expect(await googleReloadNotice(8, 7, refused)).toEqual({ text, rev: 8 })
})
