import { expect, test } from 'vitest'
import { themeUi } from '../shared/themeUi'
import { type AppState, DEFAULT_STATE, type LiveTick } from '../shared/types'
import { type DojiOptions, createDoji } from './createDoji'
import { googleUrlsFrom } from './googleClient'
import { md5Hex } from './hash'
import { FLUSH_MS } from './liveHub'
import { type Asked, answerOf, createMemoryAlertWatch, createMemoryPorts } from './memoryPorts'
import chart from './provider/__fixtures__/chart-aapl-split.json'
import earnings from './provider/__fixtures__/earnings-aapl.json'
import { YAHOO_STREAM_URL } from './provider/yahooStream'
import { TELL_AFTER_MS } from './telegramAlerts'

const AAPL = 'CgRBQVBMFYWbsEMYsKqF4cFoKgNOTVMwCDgBRYGdlz9IiIfKBWUAUoRAsAFQ2AEE9QIAUoRA/QKBnZc/'
const AAPL_TIME = 1795532303000
const TOKEN = `123456:${'a'.repeat(35)}`
// Another token of the bot, as a second computer may hold, and one that Telegram no longer takes.
const TOKEN_B = `123456:${'b'.repeat(35)}`
const OLD_TOKEN = `123456:${'c'.repeat(35)}`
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
    systemLanguages: () => ['en-US'],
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

test('Should tell whether Yahoo answers and whether a backup takes over', async () => {
  const { ask } = makeDoji(
    { testHooks: true },
    { answer: (url) => (url.startsWith('https://twelve.test/') ? answerOf({ status: 'ok', values: [] }) : answerOf(chart)) },
  )
  const status = async () => ((await ask('GET', '/api/yahoo')) as { body: unknown }).body
  const history = () => ask('GET', '/api/history?symbol=AAPL')
  expect(await status()).toEqual({ answering: true, backup: false })
  await ask('PUT', '/api/test/yahoo', { down: true })
  await history()
  await history()
  expect(await status()).toEqual({ answering: true, backup: false })
  await history()
  expect(await status()).toEqual({ answering: false, backup: false })
  await ask('PUT', '/api/backup', { source: 'twelveData', key: 'k'.repeat(32) })
  expect(await status()).toEqual({ answering: false, backup: true })
  await ask('PUT', '/api/test/yahoo', { down: false })
  await history()
  expect(await status()).toEqual({ answering: true, backup: false })
})

test('Should count a backup for what is failing: the prices have Finnhub and the histories the other two', async () => {
  const { ask } = makeDoji({ testHooks: true }, { answer: () => answerOf({}, 404) })
  const status = async () => ((await ask('GET', '/api/yahoo')) as { body: unknown }).body
  await ask('PUT', '/api/test/yahoo', { quotesDown: true })
  for (let attempt = 0; attempt < 3; attempt += 1) await ask('GET', '/api/quotes?symbols=AAPL')
  expect(await status()).toEqual({ answering: false, backup: false })
  await ask('PUT', '/api/backup', { source: 'twelveData', key: 'k'.repeat(32) })
  expect(await status()).toEqual({ answering: false, backup: false })
  await ask('PUT', '/api/backup', { source: 'finnhub', key: 'k'.repeat(32) })
  expect(await status()).toEqual({ answering: false, backup: true })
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

test('Should send Google back to the address the platform opens for each sign-in', async () => {
  let port = 5000
  const closed: string[] = []
  const googleReturn = {
    open: async () => `http://127.0.0.1:${(port += 1)}/oauth/google`,
    close: () => void closed.push('closed'),
  }
  const { ask } = makeDoji({ google: { client: { id: 'client', secret: 'secret' }, urls: googleUrlsFrom({}) } }, { googleReturn })
  const first = (await ask('POST', '/api/google/sign-in')) as { body: { url: string } }
  expect(new URL(first.body.url).searchParams.get('redirect_uri')).toBe('http://127.0.0.1:5001/oauth/google')
  const second = (await ask('POST', '/api/google/sign-in')) as { body: { url: string } }
  expect(new URL(second.body.url).searchParams.get('redirect_uri')).toBe('http://127.0.0.1:5002/oauth/google')
  expect(closed).toEqual([])
  await ask('DELETE', '/api/google/sign-in')
  expect(closed).toEqual(['closed'])
})

test('Should offer no way back on the return page when the platform answers the return', async () => {
  const googleReturn = { open: async () => 'http://127.0.0.1:5001/oauth/google', close: () => undefined }
  const app = makeDoji({}, { googleReturn })
  const page = await app.doji.returnPage('denied')
  expect(page).toContain('You can close this tab.')
  expect(page).not.toContain('href=')
  const web = makeDoji()
  expect(await web.doji.returnPage('denied')).toContain('<a href="/">Back to doji</a>')
})

test('Should refuse to start a sign-in with no address to come back to', async () => {
  const { ask } = makeDoji({ google: { client: { id: 'client', secret: 'secret' }, urls: googleUrlsFrom({}) } })
  expect(await ask('POST', '/api/google/sign-in')).toMatchObject({ status: 409, body: { error: 'not_configured' } })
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

test('Should write the page in the language the settings choose', async () => {
  const { doji, ask } = makeDoji()
  await ask('PUT', '/api/state', { ...DEFAULT_STATE, language: 'es' })
  const page = await doji.returnPage('offline', ['en-US'])
  expect(page).toContain('<html lang="es">')
  expect(page).toContain('<h1>No se pudo conectar con Google</h1>')
})

test('Should write the page in the language the system asks for when the settings leave it to the system', async () => {
  const { doji } = makeDoji()
  expect(await doji.returnPage('offline', ['es-ES', 'en'])).toContain('<html lang="es">')
  expect(await doji.returnPage('offline', ['fr-FR'])).toContain('<html lang="en">')
  expect(await doji.returnPage('offline', [])).toContain('<html lang="en">')
})

test('Should ask the options for the system languages when the request names none', async () => {
  const { doji } = makeDoji({ systemLanguages: () => ['es-MX'] })
  expect(await doji.returnPage('offline')).toContain('<html lang="es">')
})

test('Should have no page to show without one of the five results', async () => {
  const { doji } = makeDoji()
  expect(await Promise.all([null, '', 'nothing', 'constructor'].map((asked) => doji.returnPage(asked)))).toEqual([null, null, null, null])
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

test('Should hand the alerts to the platform that watches them, and record and show what it fires', async () => {
  const { watch, box, fire } = createMemoryAlertWatch()
  const { ask, doji, advance, asked, sockets } = makeDoji({}, { alertWatch: watch })
  const line = { id: 'h', kind: 'hline', pane: 'price', timeframe: 'D', value: 60, color: '#FFFFFF', width: 1, pricedAt: '2020-01-01', alert: true }
  await ask('PUT', '/api/state', { ...DEFAULT_STATE, lines: { KO: [line] } })
  const shown: string[] = []
  doji.alerts.subscribe((alerts) => shown.push(...alerts.map((alert) => alert.id)))
  doji.start()
  await settled()
  expect(box.plans.at(-1)?.lines.map((planned) => planned.id)).toEqual(['h'])
  asked.length = 0
  advance(30_000)
  await settled()
  expect(asked.some(({ url }) => url.includes('symbols=KO'))).toBe(false)
  expect(sockets).toEqual([])
  fire([{ event: { id: 'e1', symbol: 'KO', level: 60, price: 61, direction: 'up', at: '2026-11-24T12:00:00.000Z', text: null }, drawingId: 'h', day: '2026-11-24' }])
  await settled()
  const saved = (await ask('GET', '/api/state')) as { body: AppState }
  expect(saved.body.alertHistory.map((event) => event.id)).toEqual(['e1'])
  expect(saved.body.lines.KO[0]).not.toHaveProperty('alert')
  expect(shown).toEqual(['e1'])
  expect(asked.some(({ url }) => url.startsWith('https://telegram.test/'))).toBe(false)
})

// One Google Drive, for every computer that is given these answers, and a Telegram that notes what it is told.
const fakeGoogleHttp = () => {
  const drive = { folder: false, file: null as { text: string; changedAt: string } | null, versions: [] as string[] }
  const told: string[] = []
  // The chat of each message told, and the token it came with.
  const sent: { chat: number; token: string }[] = []

  const infoOf = (file: NonNullable<typeof drive.file>) => ({ id: 'file', md5Checksum: md5Hex(file.text), modifiedTime: file.changedAt })

  // The metadata and the text of a multipart upload.
  const store = (body: string) => {
    const lines = body.split('\r\n')
    drive.file = { text: lines.at(-3) as string, changedAt: (JSON.parse(lines[3]) as { modifiedTime: string }).modifiedTime }
    drive.versions.push(md5Hex(drive.file.text))
    return answerOf(infoOf(drive.file))
  }

  const answer = (url: string, request?: Asked['request']) => {
    const { host, pathname, searchParams } = new URL(url)
    const text = typeof request?.body === 'string' ? request.body : new TextDecoder().decode(request?.body)
    if (host === 'telegram.test') {
      if (pathname.endsWith('/sendMessage')) {
        const token = pathname.split('/')[1].slice('bot'.length)
        if (token === OLD_TOKEN) return answerOf({ ok: false }, 401)
        const message = JSON.parse(text) as { chat_id: number; text: string }
        told.push(message.text)
        sent.push({ chat: message.chat_id, token })
      }
      return answerOf({ ok: true, result: {} })
    }
    if (pathname === '/token') return answerOf({ access_token: 'access', expires_in: 3600 })
    if (pathname.startsWith('/upload/drive/v3/files')) return store(text)
    if (pathname === '/drive/v3/files' && request?.method === 'POST') {
      drive.folder = true
      return answerOf({ id: 'folder' })
    }
    if (pathname === '/drive/v3/files') {
      if (searchParams.get('q')?.includes("name = 'state.json'")) return answerOf({ files: drive.file ? [infoOf(drive.file)] : [] })
      return answerOf({ files: drive.folder ? [{ id: 'folder' }] : [] })
    }
    if (pathname === '/drive/v3/files/file/revisions' && drive.file) {
      return answerOf({ revisions: drive.versions.map((md5Checksum) => ({ md5Checksum })) })
    }
    if (pathname === '/drive/v3/files/file' && drive.file) {
      if (searchParams.get('alt') !== 'media') return answerOf(infoOf(drive.file))
      return answerOf(new TextEncoder().encode(drive.file.text))
    }
    return answerOf({}, 404)
  }

  return { answer, told, sent }
}

// A computer signed in to that Drive, with a Telegram chat linked or without Telegram.
const onDrive = (answer: ReturnType<typeof fakeGoogleHttp>['answer'], token: string | null, chatId = 7) => {
  const computer = makeDoji(
    {
      testHooks: true,
      offline: { ...ONLINE, yahoo: true },
      google: {
        client: { id: 'client', secret: 'secret' },
        urls: googleUrlsFrom({ DOJI_GOOGLE_API: 'https://google.test' }),
        redirectUri: 'http://127.0.0.1:4790/oauth/google',
      },
    },
    { answer },
  )
  computer.secrets.set('google', JSON.stringify({ email: 'ana@example.com', refreshToken: 'r' }))
  if (token) computer.secrets.set('telegram', JSON.stringify({ token, bot: 'doji_bot', chatId }))
  return computer
}

type Computer = ReturnType<typeof onDrive>

const wait = async (computer: Computer, ms: number): Promise<void> => {
  computer.advance(ms)
  await settled()
}

const KO_LINE = { id: 'h', kind: 'hline', pane: 'price', timeframe: 'D', value: 60, color: '#FFFFFF', width: 1, pricedAt: '2020-01-01', alert: true }

// Gives these computers the same settings through the same Drive, and has the price of KO cross its line on each.
const crossOnEach = async (computers: Computer[]) => {
  await computers[0].ask('PUT', '/api/state', { ...DEFAULT_STATE, lines: { KO: [KO_LINE] } })
  for (const computer of computers) {
    computer.doji.start()
    await settled()
    await wait(computer, 3_000)
  }
  for (const computer of computers) {
    await computer.ask('PUT', '/api/test/prices', { KO: 61 })
    expect(await computer.ask('PUT', '/api/test/prices', { KO: 59 })).toMatchObject({ body: { fired: [{ symbol: 'KO' }] } })
  }
}

const twoThatSawTheCrossing = async (telegramOnB: boolean, tokenOfA = TOKEN) => {
  const google = fakeGoogleHttp()
  const a = onDrive(google.answer, tokenOfA)
  const b = onDrive(google.answer, telegramOnB ? TOKEN_B : null)
  await crossOnEach([a, b])
  return { a, b, told: google.told, sent: google.sent }
}

// The time passes on all of them at once, so that what one takes to Drive is there when another looks.
const pass = async (computers: Computer[], seconds: number) => {
  for (let second = 0; second < seconds; second += 1) {
    computers.forEach((computer) => computer.advance(1_000))
    await settled()
  }
}

const historyOf = async (computer: Computer) => ((await computer.ask('GET', '/api/state')) as { body: AppState }).body.alertHistory

// `receipt`: whether every computer should end knowing it was told. One without Telegram has no reason to look again.
const expectToldOnce = async (told: string[], computers: Computer[], receipt: boolean) => {
  for (const computer of computers) await wait(computer, TELL_AFTER_MS)
  // Long enough for whoever left it to the other to look again, and to tell it had no receipt come.
  await pass(computers, 40)
  expect(told.filter((text) => text.startsWith('🔔 KO crossed'))).toHaveLength(1)
  const record = { symbol: 'KO', ...(receipt ? { told: true } : {}) }
  for (const computer of computers) expect(await historyOf(computer)).toMatchObject([record])
}

test.each([
  ['A', 'also', true],
  ['B', 'also', true],
  ['B', 'not', false],
  ['A', 'not', false],
])(
  'Should tell Telegram once when two computers that share Drive see the same alert, %s reaching Drive first and Telegram %s linked on B',
  async (first, _linked, telegramOnB) => {
    const { a, b, told } = await twoThatSawTheCrossing(telegramOnB)
    const order = first === 'A' ? [a, b] : [b, a]
    for (const computer of order) await wait(computer, 3_000)
    await expectToldOnce(told, order, telegramOnB)
  },
)

test('Should tell Telegram once each of the alerts that fire close after one another on two computers', async () => {
  const symbols = ['KO', 'PEP', 'IBM', 'MMM', 'DIS', 'CAT']
  const google = fakeGoogleHttp()
  const a = onDrive(google.answer, TOKEN)
  const b = onDrive(google.answer, TOKEN_B)
  const both = [a, b]
  await a.ask('PUT', '/api/state', { ...DEFAULT_STATE, lines: Object.fromEntries(symbols.map((symbol) => [symbol, [KO_LINE]])) })
  for (const computer of both) {
    computer.doji.start()
    await settled()
    await wait(computer, 3_000)
    await computer.ask('PUT', '/api/test/prices', Object.fromEntries(symbols.map((symbol) => [symbol, 61])))
  }
  // Time passes on both at once, so that they reach Drive together.
  for (const symbol of symbols) {
    for (const computer of both) await computer.ask('PUT', '/api/test/prices', { [symbol]: 59 })
    await pass(both, 2)
  }
  await pass(both, TELL_AFTER_MS / 1_000 + 40)
  const toldOf = symbols.map((symbol) => [symbol, google.told.filter((text) => text.startsWith(`🔔 ${symbol} crossed`)).length])
  expect(toldOf).toEqual(symbols.map((symbol) => [symbol, 1]))
})

test('Should tell Telegram at once when this computer does not keep its settings in Google Drive', async () => {
  const google = fakeGoogleHttp()
  const computer = onDrive(google.answer, TOKEN)
  computer.secrets.delete('google')
  await computer.ask('PUT', '/api/state', { ...DEFAULT_STATE, lines: { KO: [KO_LINE] } })
  computer.doji.start()
  await settled()
  await computer.ask('PUT', '/api/test/prices', { KO: 61 })
  await computer.ask('PUT', '/api/test/prices', { KO: 59 })
  await settled()
  expect(google.told.filter((text) => text.startsWith('🔔 KO crossed'))).toHaveLength(1)
  expect(computer.asked.filter(({ url }) => url.startsWith('https://google.test/'))).toEqual([])
})

test('Should tell Telegram once when two computers upload the same alert to Drive at the same moment', async () => {
  const { a, b, told } = await twoThatSawTheCrossing(true)
  a.advance(3_000)
  b.advance(3_000)
  await settled()
  await expectToldOnce(told, [a, b], true)
})

test.each([
  ['cannot deliver it', OLD_TOKEN, false],
  ['stops before telling it', TOKEN, true],
])('Should tell Telegram from the other computer when the one whose record Drive kept %s', async (_why, tokenOfA, stops) => {
  const { a, b, sent } = await twoThatSawTheCrossing(true, tokenOfA)
  await wait(a, 3_000)
  await wait(b, 3_000)
  // One that stops runs nothing more once its record is in Drive.
  await pass(stops ? [b] : [a, b], 10)
  expect(sent).toEqual([])
  await pass([b], 30)
  expect(sent).toEqual([{ chat: 7, token: TOKEN_B }])
})

test('Should tell a chat though a computer of another chat has already told the alert', async () => {
  const google = fakeGoogleHttp()
  // C and D tell one chat, A another. Drive keeps the record of C, which cannot deliver it.
  const c = onDrive(google.answer, OLD_TOKEN, 7)
  const a = onDrive(google.answer, TOKEN, 8)
  const d = onDrive(google.answer, TOKEN_B, 7)
  await crossOnEach([c, a, d])
  for (const computer of [c, a, d]) await wait(computer, 3_000)
  await wait(a, TELL_AFTER_MS)
  await pass([c, a, d], 45)
  expect(google.sent).toEqual([
    { chat: 8, token: TOKEN },
    { chat: 7, token: TOKEN_B },
  ])
})

type Page = AppState & { theme: string }

const pageOf = async (computer: Computer) => ((await computer.ask('GET', '/api/state')) as { body: Page }).body

const replacedBy = async (computer: Computer) => ((await computer.ask('GET', '/api/google')) as { body: { replacedRev: number | null } }).body.replacedRev

test('Should keep what an open page sends after doji writes that Telegram was told, and the receipt with it', async () => {
  const google = fakeGoogleHttp()
  const computer = onDrive(google.answer, TOKEN)
  await crossOnEach([computer])
  await wait(computer, 3_000)
  const page = await pageOf(computer)
  await pass([computer], 20)
  expect(google.sent).toHaveLength(1)
  expect((await pageOf(computer)).rev).toBe(page.rev)
  expect(await computer.ask('PUT', '/api/state', { ...page, theme: 'light' })).toMatchObject({ status: 200 })
  expect(await pageOf(computer)).toMatchObject({ theme: 'light', alertHistory: [{ symbol: 'KO', told: true }] })
})

test('Should not disturb the open pages of the other computer when the receipt reaches it from Drive', async () => {
  const { a, b, sent } = await twoThatSawTheCrossing(true)
  await wait(a, 3_000)
  await wait(b, 3_000)
  await pass([a, b], 6)
  // A change of its own on B, made before the receipt arrives: what Drive brings next is added to it.
  await b.ask('PUT', '/api/state', { ...(await pageOf(b)), theme: 'light' })
  const [page, replaced] = [await pageOf(b), await replacedBy(b)]
  expect(page.alertHistory[0].told).toBeUndefined()
  await pass([a, b], 40)
  expect(sent).toHaveLength(1)
  expect(await historyOf(b)).toMatchObject([{ symbol: 'KO', told: true }])
  expect((await pageOf(b)).rev).toBe(page.rev)
  // Nor is there anything to tell of what Drive changed.
  expect(await replacedBy(b)).toBe(replaced)
  expect(await b.ask('PUT', '/api/state', { ...page, symbol: 'PEP' })).toMatchObject({ status: 200 })
  expect(await historyOf(b)).toMatchObject([{ symbol: 'KO', told: true }])
})

test('Should take the receipt to Drive at once though the computer that told keeps saving', async () => {
  const { a, b, sent } = await twoThatSawTheCrossing(true)
  await wait(a, 3_000)
  await wait(b, 3_000)
  await pass([a, b], 8)
  // From then on someone uses A, with a change saved every two seconds: each puts off the upload of the one before.
  for (let change = 0; change < 15; change += 1) {
    const page = await pageOf(a)
    expect(await a.ask('PUT', '/api/state', { ...page, symbol: change % 2 ? 'KO' : 'PEP' })).toMatchObject({ status: 200 })
    await pass([a, b], 2)
  }
  await pass([a, b], 20)
  expect(sent).toHaveLength(1)
})
