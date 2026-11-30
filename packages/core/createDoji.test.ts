import { expect, test } from 'vitest'
import { themeUi } from '../shared/themeUi'
import { DEFAULT_STATE, type LiveTick } from '../shared/types'
import { type DojiOptions, createDoji } from './createDoji'
import { googleUrlsFrom } from './googleClient'
import { FLUSH_MS } from './liveHub'
import { answerOf, createMemoryPorts } from './memoryPorts'
import chart from './provider/__fixtures__/chart-aapl-split.json'
import earnings from './provider/__fixtures__/earnings-aapl.json'
import { YAHOO_STREAM_URL } from './provider/yahooStream'

const AAPL = 'CgRBQVBMFYWbsEMYsKqF4cFoKgNOTVMwCDgBRYGdlz9IiIfKBWUAUoRAsAFQ2AEE9QIAUoRA/QKBnZc/'
const AAPL_TIME = 1795532303000
const TOKEN = `123456:${'a'.repeat(35)}`
const ONLINE = { yahoo: false, telegram: false, google: false, twelveData: false, alphaVantage: false, finnhub: false }
const OFFLINE = { yahoo: true, telegram: true, google: true, twelveData: true, alphaVantage: true, finnhub: true }

const makeDoji = (over: Partial<DojiOptions> = {}, memory: Parameters<typeof createMemoryPorts>[0] = {}) => {
  const platform = createMemoryPorts(memory)
  const errors: [string, unknown][] = []
  const doji = createDoji(platform.ports, {
    version: '1.2.3',
    google: {
      client: { id: 'client', secret: 'secret' },
      urls: googleUrlsFrom({}),
      redirectUri: 'http://127.0.0.1:4790/oauth/google',
    },
    apis: {
      telegram: 'https://telegram.test',
      twelveData: 'https://twelve.test',
      alphaVantage: 'https://alpha.test',
      finnhub: 'https://finnhub.test',
    },
    offline: ONLINE,
    testHooks: false,
    logError: (message, error) => errors.push([message, error]),
    ...over,
  })
  const ask = (method: string, target: string, body: unknown = null) => {
    const url = new URL(target, 'http://127.0.0.1')
    return doji.api({ method, path: url.pathname, query: url.searchParams, body })
  }
  return { ...platform, doji, ask, errors }
}

// Lets what runs in the background finish: the memory ports answer without waiting for anything.
const settled = () => new Promise<void>((done) => setTimeout(done, 0))

const telegramBot = (url: string) =>
  url.startsWith('https://telegram.test/') ? answerOf({ ok: true, result: { username: 'doji_bot' } }) : answerOf({}, 404)

test('Should answer with the default settings while there are no files', async () => {
  const { ask, names } = makeDoji()
  expect(await ask('GET', '/api/state')).toEqual({ status: 200, body: DEFAULT_STATE })
  expect(names()).toEqual([])
})

test('Should keep the settings a page saves in state.json', async () => {
  const { ask, ports } = makeDoji()
  expect(await ask('PUT', '/api/state', { ...DEFAULT_STATE, symbol: 'KO' })).toEqual({ status: 200, body: { ok: true, rev: 2 } })
  expect(JSON.parse((await ports.files.readText('state.json')) ?? '')).toMatchObject({ symbol: 'KO', rev: 2 })
})

test('Should keep a Telegram bot in its own secret and never in the settings', async () => {
  const { ask, ports, names, secrets } = makeDoji({}, { answer: telegramBot })
  await ask('PUT', '/api/state', DEFAULT_STATE)
  expect(await ask('PUT', '/api/telegram', { token: TOKEN })).toMatchObject({ status: 200, body: { connected: true } })
  await ask('PUT', '/api/state', { ...DEFAULT_STATE, rev: 2 })
  expect([...secrets]).toEqual([['telegram', JSON.stringify({ token: TOKEN, bot: 'doji_bot' })]])
  const contents = await Promise.all(names().map((name) => ports.files.readText(name)))
  expect(contents.join('')).not.toContain(TOKEN)
})

test('Should keep what it downloads under cache/', async () => {
  const image = new Uint8Array([1, 2, 3])
  const { ask, names, sessions } = makeDoji(
    {},
    {
      answer: (url) => {
        if (url.includes('/v8/finance/chart/')) return answerOf(chart)
        if (url.includes('/quoteSummary/')) return answerOf(earnings)
        if (url.startsWith('https://financialmodelingprep.com/')) return answerOf(image, 200, 'image/png')
        return answerOf({}, 404)
      },
    },
  )
  expect(await ask('GET', '/api/history?symbol=AAPL')).toMatchObject({ status: 200 })
  expect(await ask('GET', '/api/logo?symbol=AAPL')).toEqual({ status: 200, image: { bytes: image, contentType: 'image/png' } })
  expect(await ask('GET', '/api/earnings?symbol=AAPL')).toMatchObject({ status: 200, body: { next: '2027-01-28' } })
  await ask('GET', '/api/profile?symbol=AAPL')
  expect(names()).toEqual([
    'cache/AAPL.json',
    'cache/earnings.json',
    'cache/logos/AAPL.img',
    'cache/logos/AAPL.json',
    'cache/profiles.json',
  ])
  expect(sessions.opened).toBe(1)
})

test('Should ask nothing of Yahoo, the logos, Telegram or Google while offline, and open no socket', async () => {
  const { ask, doji, advance, asked, sockets, sessions } = makeDoji({ offline: OFFLINE }, { answer: telegramBot })
  doji.hub.join(['AAPL'], () => undefined)
  advance(60_000)
  expect(await ask('GET', '/api/search?q=apple')).toMatchObject({ status: 502 })
  expect(await ask('GET', '/api/logo?symbol=AAPL')).toMatchObject({ status: 404 })
  expect(await ask('GET', '/api/earnings?symbol=AAPL')).toMatchObject({ status: 200, body: { next: null } })
  expect(await ask('PUT', '/api/telegram', { token: TOKEN })).toMatchObject({ status: 502 })
  const signIn = (await ask('POST', '/api/google/sign-in')) as { body: { url: string } }
  const state = new URL(signIn.body.url).searchParams.get('state') ?? ''
  await expect(doji.finishSignIn(new URLSearchParams({ state, code: 'code' }))).rejects.toThrow('offline')
  expect(asked).toEqual([])
  expect(sockets).toEqual([])
  expect(sessions.opened).toBe(0)
})

const SOURCES = ['twelveData', 'alphaVantage', 'finnhub'] as const

// Histories and quotes, often enough for the backups to be asked.
const askForPrices = async (ask: ReturnType<typeof makeDoji>['ask']) => {
  for (const source of SOURCES) await ask('PUT', '/api/backup', { source, key: `${source}${'k'.repeat(16)}` })
  // A backup is asked from the third failure in a row on.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    expect(await ask('GET', '/api/history?symbol=AAPL')).toMatchObject({ status: 502 })
    expect(await ask('GET', '/api/quotes?symbols=AAPL')).toMatchObject({ status: 502 })
  }
}

test('Should ask no backup source while offline', async () => {
  const { ask, asked } = makeDoji({ offline: OFFLINE })
  await askForPrices(ask)
  expect(asked).toEqual([])
})

test('Should ask each backup source at its own address with its own key, also one left in reach while offline', async () => {
  const all = makeDoji({ offline: { ...ONLINE, yahoo: true } })
  await askForPrices(all.ask)
  const key = (source: string) => `${source}${'k'.repeat(16)}`
  expect(all.asked.map(({ url }) => url)).toEqual([
    `https://twelve.test/time_series?symbol=AAPL&interval=1day&outputsize=5000&order=asc&apikey=${key('twelveData')}`,
    `https://alpha.test/query?function=TIME_SERIES_DAILY&symbol=AAPL&apikey=${key('alphaVantage')}`,
    `https://finnhub.test/quote?symbol=AAPL&token=${key('finnhub')}`,
  ])
  const one = makeDoji({ offline: { ...OFFLINE, finnhub: false } })
  await askForPrices(one.ask)
  expect(one.asked.map(({ url }) => new URL(url).host)).toEqual(['finnhub.test'])
})

test('Should try a backup source again at once when its key changes', async () => {
  const { ask, asked } = makeDoji({ offline: { ...OFFLINE, twelveData: false } })
  const save = () => ask('PUT', '/api/backup', { source: 'twelveData', key: 'k'.repeat(32) })
  await save()
  // Asked on the third failure, and not again while that answer stands.
  for (let attempt = 0; attempt < 4; attempt += 1) await ask('GET', '/api/history?symbol=AAPL')
  expect(asked).toHaveLength(1)
  await save()
  await ask('GET', '/api/history?symbol=AAPL')
  expect(asked).toHaveLength(2)
})

test("Should serve the last price of Finnhub while Yahoo's quotes keep failing, by the platform's clock", async () => {
  const { ask, advance, asked } = makeDoji(
    { testHooks: true },
    { answer: (url) => (url.startsWith('https://finnhub.test/') ? answerOf({ c: 210, pc: 200 }) : answerOf({}, 404)) },
  )
  await ask('PUT', '/api/backup', { source: 'finnhub', key: 'k'.repeat(32) })
  await ask('PUT', '/api/test/yahoo', { quotesDown: true })
  const quotes = () => ask('GET', '/api/quotes?symbols=AAPL')
  await quotes()
  await quotes()
  const served = { status: 200, body: [{ symbol: 'AAPL', price: 210, source: 'Finnhub' }] }
  expect(await quotes()).toMatchObject(served)
  advance(59_000)
  expect(await quotes()).toMatchObject(served)
  expect(asked).toHaveLength(1)
  advance(1000)
  await quotes()
  expect(asked).toHaveLength(1)
  advance(10_000)
  await quotes()
  expect(asked).toHaveLength(2)
})

test("Should tell how old a history of the watchlist is by the platform's clock", async () => {
  const { ask, advance, asked } = makeDoji({}, { now: Date.parse('2030-01-01T12:00:00Z'), answer: () => answerOf(chart) })
  const metrics = () => ask('GET', '/api/watchlist/metrics?symbols=AAPL')
  expect(await metrics()).toMatchObject({ body: { pending: 1 } })
  await settled()
  advance(60_000)
  expect(await metrics()).toMatchObject({ body: { pending: 0 } })
  advance(40 * 60_000)
  expect(await metrics()).toMatchObject({ body: { pending: 1 } })
  await settled()
  expect(asked).toHaveLength(2)
})

test("Should date a backup history by the platform's clock", async () => {
  const series = { status: 'ok', values: [{ datetime: '2029-12-31', open: '1', high: '1', low: '1', close: '1' }] }
  const { ask } = makeDoji(
    {},
    {
      now: Date.parse('2030-01-01T12:00:00Z'),
      answer: (url) => (url.startsWith('https://twelve.test/') ? answerOf(series) : answerOf({}, 500)),
    },
  )
  await ask('PUT', '/api/backup', { source: 'twelveData', key: 'k'.repeat(32) })
  const history = () => ask('GET', '/api/history?symbol=AAPL')
  await history()
  await history()
  expect(await history()).toMatchObject({ status: 200, body: { source: 'Twelve Data', fetchedAt: '2030-01-01T12:00:00.000Z' } })
})

test('Should send the Google sign-in back to the address it is given', async () => {
  const { ask } = makeDoji()
  const signIn = (await ask('POST', '/api/google/sign-in')) as { body: { url: string } }
  expect(new URL(signIn.body.url).searchParams.get('redirect_uri')).toBe('http://127.0.0.1:4790/oauth/google')
})

test('Should show the page Google returns to in the theme of doji, asking nothing of the network', async () => {
  const { doji, ask, asked, sockets } = makeDoji()
  await ask('PUT', '/api/state', { ...DEFAULT_STATE, theme: 'light' })
  const page = await doji.returnPage('offline')
  expect(page).toContain("<h1>Couldn't reach Google</h1>")
  expect(page).toContain(`--bg: ${themeUi.light.bg};`)
  expect(page).not.toContain('prefers-color-scheme')
  expect(asked).toEqual([])
  expect(sockets).toEqual([])
})

test("Should show the page in doji's own theme while there are no settings", async () => {
  const { doji, names } = makeDoji()
  expect(await doji.returnPage('denied')).toContain(`--bg: ${themeUi.doji.bg};`)
  expect(names()).toEqual([])
})

test('Should let the system choose the colours of the page when the settings cannot be read', async () => {
  const { doji, ports } = makeDoji()
  await ports.files.write('state.json', '{', { flushed: false })
  const page = await doji.returnPage('expired')
  expect(page).toContain('<h1>This sign-in link has expired</h1>')
  expect(page).toContain('prefers-color-scheme: dark')
})

test('Should have no page to show without one of the five results', async () => {
  const { doji } = makeDoji()
  expect(await Promise.all([null, '', 'nothing', 'constructor'].map(doji.returnPage))).toEqual([null, null, null, null])
})

test('Should tell of a success only while someone is signed in, naming who', async () => {
  const { doji, ask, ports, asked } = makeDoji()
  expect(await doji.returnPage('ok')).toBeNull()
  await ports.secrets('google').save({ email: 'ana@example.com', refreshToken: 'refresh' })
  expect(await doji.returnPage('ok')).toContain('doji will keep your settings in your Drive as ana@example.com.')
  // A sign-in that expired is not one that went well, nor while it is being done again.
  await ports.secrets('google').save({ email: 'ana@example.com' })
  expect(await doji.returnPage('ok')).toBeNull()
  await ask('POST', '/api/google/sign-in')
  expect(await doji.returnPage('ok')).toBeNull()
  expect(asked).toEqual([])
})

test('Should tell of no success in a doji without Google', async () => {
  const { doji, ports } = makeDoji({ google: { client: null, urls: googleUrlsFrom({}), redirectUri: 'http://127.0.0.1/oauth/google' } })
  await ports.secrets('google').save({ email: 'ana@example.com', refreshToken: 'refresh' })
  expect(await doji.returnPage('ok')).toBeNull()
})

test('Should offer no test routes unless the test hooks are on', async () => {
  const off = makeDoji()
  expect(await off.ask('PUT', '/api/test/prices', { KO: 1 })).toMatchObject({ status: 404 })
  expect(await off.ask('PUT', '/api/test/yahoo', { down: true })).toMatchObject({ status: 404 })
  const on = makeDoji({ testHooks: true }, { answer: () => answerOf(chart) })
  expect(await on.ask('PUT', '/api/test/prices', { KO: 1 })).toEqual({ status: 200, body: { fired: [] } })
  expect(await on.ask('PUT', '/api/test/yahoo', { down: true })).toEqual({ status: 200, body: { down: true, quotesDown: false } })
  expect(await on.ask('GET', '/api/history?symbol=AAPL')).toMatchObject({ status: 502 })
  expect(on.asked).toEqual([])
})

test('Should pass the prices of the live socket on to whoever joins the hub, and log what it cannot read', () => {
  const { doji, advance, sockets, errors } = makeDoji({}, { now: AAPL_TIME })
  const heard: LiveTick[][] = []
  doji.hub.join(['AAPL'], (ticks) => heard.push(ticks))
  expect(sockets.map((socket) => socket.url)).toEqual([YAHOO_STREAM_URL])
  sockets[0].emit('open')
  sockets[0].emit('message', { data: 'not json' })
  sockets[0].emit('message', { data: JSON.stringify({ message: AAPL }) })
  advance(FLUSH_MS)
  expect(heard).toMatchObject([[{ symbol: 'AAPL', price: 353.215 }]])
  expect(errors).toEqual([['Could not read a live price from Yahoo:', expect.any(SyntaxError)]])
})

test('Should refuse settings it cannot read, say what is wrong, and go on only when told to', async () => {
  const { ask, ports, names } = makeDoji()
  await ask('PUT', '/api/state', { ...DEFAULT_STATE, symbol: 'KO', notes: { KO: 'n' } })
  const odd = ((await ports.files.readText('state.json')) ?? '').replace('"theme": "doji"', '"theme": "neon"')
  await ports.files.write('state.json', odd, { flushed: true })
  const refused = { status: 500, body: { error: 'unreadable_state', problem: { kind: 'parts', parts: ['theme'] } } }
  const read = (await ask('GET', '/api/state')) as { body: { problem: { id: string } } }
  expect(read).toMatchObject(refused)
  expect(await ask('PUT', '/api/state', { ...DEFAULT_STATE, rev: 2 })).toMatchObject(refused)
  expect(await ask('PATCH', '/api/state', { rev: 2, changes: { theme: 'light' } })).toMatchObject(refused)
  expect(await ports.files.readText('state.json')).toBe(odd)
  expect(names()).toEqual(['state.json'])
  expect(await ask('PUT', '/api/state/repair', { problem: 'another' })).toMatchObject({ status: 409 })
  expect(await ask('PUT', '/api/state/repair', { problem: read.body.problem.id })).toEqual({ status: 200, body: { ok: true } })
  expect(await ask('GET', '/api/state')).toMatchObject({ status: 200, body: { symbol: 'KO', theme: 'doji', notes: { KO: 'n' } } })
  const copy = names().find((name) => name.startsWith('state.json.bak-')) ?? ''
  expect(await ports.files.readText(copy)).toBe(odd)
})

test('Should watch the alerts of the settings it is told to open without a part it cannot read', async () => {
  const { ask, ports, doji, advance, asked } = makeDoji()
  const line = { id: 'h', kind: 'hline', pane: 'price', timeframe: 'D', value: 60, color: '#FFFFFF', width: 1, pricedAt: '2020-01-01', alert: true }
  await ask('PUT', '/api/state', { ...DEFAULT_STATE, lines: { KO: [line] } })
  doji.start()
  await settled()
  const file = JSON.parse((await ports.files.readText('state.json')) ?? '') as Record<string, unknown>
  await ports.files.write('state.json', JSON.stringify({ ...file, theme: 'neon', lines: { PEP: [line] } }), { flushed: true })
  const read = (await ask('GET', '/api/state')) as { body: { problem: { id: string } } }
  await ask('PUT', '/api/state/repair', { problem: read.body.problem.id })
  asked.length = 0
  advance(30_000)
  await settled()
  expect(asked.some(({ url }) => url.includes('PEP'))).toBe(true)
  expect(asked.some(({ url }) => url.includes('symbols=KO'))).toBe(false)
})
