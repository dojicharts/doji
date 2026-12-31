// A whole doji in memory for the tests, over sources of data that answer at once and reach nothing outside.
import { type Doji, createDoji } from '../../core/createDoji'
import { googleUrlsFrom } from '../../core/googleClient'
import { driveTextOf } from '../../core/googleSync'
import { md5Hex } from '../../core/hash'
import { FLUSH_MS } from '../../core/liveHub'
import { answerOf, createMemoryPorts } from '../../core/memoryPorts'
import type { HttpAnswer, HttpRequest } from '../../core/ports'
import chart from '../../core/provider/__fixtures__/chart-aapl-split.json'
import earnings from '../../core/provider/__fixtures__/earnings-aapl.json'
import search from '../../core/provider/__fixtures__/search-apple.json'
import spark from '../../core/provider/__fixtures__/spark.json'
import { dayInZone } from '../../shared/dates'
import type { AppState } from '../../shared/types'

// Yahoo knows every symbol but this one.
export const UNKNOWN_SYMBOL = 'NOPE'
// Telegram takes this token and no other.
export const TELEGRAM_TOKEN = `123456:${'a'.repeat(35)}`
export const BACKUP_KEY = 'k'.repeat(32)
// The only company with a logo.
export const LOGO_SYMBOL = 'AAPL'
export const LOGO_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 255, 128, 1])
export const GOOGLE_EMAIL = 'someone@example.com'
// What Finnhub says is the last price of every US stock.
export const FINNHUB_PRICE = 321.5

const GOOGLE = 'https://google.test'
const TELEGRAM = 'https://telegram.test'
const TWELVE_DATA = 'https://twelve.test'
const ALPHA_VANTAGE = 'https://alpha.test'
const FINNHUB = 'https://finnhub.test'
const DAY_S = 86_400

// What Drive has of a copy being uploaded in parts, and how many parts and multipart requests it has been sent.
type Fakes = { startedAt: number; driveText: string | null; session: Uint8Array[] | null; sessionSize: number; chunks: number; multiparts: number }

const missing = (): HttpAnswer => answerOf({}, 404)

const fileFor = (fakes: Fakes, text: string) => ({ id: 'file', md5Checksum: md5Hex(text), modifiedTime: new Date(fakes.startedAt).toISOString() })

// The regular quote is a minute old. Give its session a candle, too, instead of
// pairing a current trade with the last session in the archived split fixture.
const chartOf = (symbol: string, startedAt: number): unknown => {
  const [result] = chart.chart.result
  const own = symbol === 'AAPL' ? {} : { longName: `${symbol} Inc.`, shortName: `${symbol} Inc.` }
  const time = Math.floor(startedAt / 1000) - 60
  const timestamp = [...result.timestamp.slice(0, -1), time]
  const meta = { ...result.meta, ...own, symbol, regularMarketTime: time - 1 }
  return { chart: { ...chart.chart, result: [{ ...result, meta, timestamp }] } }
}

// Traded a minute before the test began, so that any live price is newer, whatever the day.
const sparkOf = (symbols: string[], startedAt: number): unknown => {
  const [{ response }] = spark.spark.result
  const meta = { ...response[0].meta, regularMarketTime: Math.floor(startedAt / 1000) - 60 }
  const result = symbols.map((symbol) => ({ symbol, response: [{ ...response[0], meta: { ...meta, symbol } }] }))
  return { spark: { result, error: null } }
}

const summaryOf = (symbol: string, startedAt: number): unknown => {
  const [result] = earnings.quoteSummary.result
  const next = Math.floor(startedAt / 1000) + 30 * DAY_S
  const price = { quoteType: 'EQUITY', longName: `${symbol} Inc.`, currency: 'USD' }
  const calendarEvents = { earnings: { earningsDate: [{ raw: next }], isEarningsDateEstimate: false } }
  return { quoteSummary: { result: [{ ...result, calendarEvents, price }] } }
}

const searched = (url: URL, startedAt: number): unknown => {
  const query = url.searchParams.get('q') ?? ''
  if (url.searchParams.get('enableLogoUrl') === 'true') return { quotes: [] }
  if (url.searchParams.get('newsCount') === '0') return search
  const item = {
    uuid: `news-${query}`,
    title: `News about ${query}`,
    publisher: 'The Wire',
    link: 'https://example.com/news',
    providerPublishTime: Math.floor(startedAt / 1000) - DAY_S,
    relatedTickers: [query],
  }
  return { news: [item] }
}

const yahoo = (url: URL, { startedAt }: Fakes): HttpAnswer => {
  const [, symbol = ''] = /\/(?:chart|quoteSummary)\/([^/]+)$/.exec(url.pathname) ?? []
  const asked = decodeURIComponent(symbol)
  if (asked === UNKNOWN_SYMBOL) return missing()
  if (url.pathname.includes('/chart/')) return answerOf(chartOf(asked, startedAt))
  if (url.pathname.includes('/quoteSummary/')) return answerOf(summaryOf(asked, startedAt))
  if (url.pathname.endsWith('/spark')) {
    const symbols = (url.searchParams.get('symbols') ?? '').split(',').filter((one) => one !== UNKNOWN_SYMBOL)
    return answerOf(sparkOf(symbols, startedAt))
  }
  return url.pathname.endsWith('/search') ? answerOf(searched(url, startedAt)) : missing()
}

const telegram = (url: URL): HttpAnswer => {
  const [, token, method] = /^\/bot([^/]+)\/(\w+)/.exec(url.pathname) ?? []
  if (token !== TELEGRAM_TOKEN) return answerOf({ ok: false }, 401)
  if (method === 'getMe') return answerOf({ ok: true, result: { username: 'doji_bot' } })
  if (method === 'getUpdates') return answerOf({ ok: true, result: [{ update_id: 1, message: { chat: { id: 7 } } }] })
  return answerOf({ ok: true, result: {} })
}

// Each backup source in its own words, for any symbol and any key.
const backup = (url: URL, { startedAt }: Fakes): HttpAnswer => {
  const backupDay = dayInZone('America/New_York', startedAt - 60_000)
  if (url.origin === TWELVE_DATA) {
    const day = { datetime: backupDay, open: '1', high: '2', low: '1', close: '2', volume: '10' }
    return answerOf({ status: 'ok', meta: { currency: 'USD', exchange: 'NYSE' }, values: [day] })
  }
  if (url.origin === ALPHA_VANTAGE) {
    const day = { '1. open': '1', '2. high': '2', '3. low': '1', '4. close': '2', '5. volume': '10' }
    return answerOf({ 'Time Series (Daily)': { [backupDay]: day } })
  }
  // Traded after Yahoo's last price, and before the test began.
  return answerOf({ c: FINNHUB_PRICE, pc: 300, t: Math.floor(startedAt / 1000) - 30 })
}

const bytesOf = (body: HttpRequest['body']): Uint8Array => (typeof body === 'string' ? new TextEncoder().encode(body) : (body ?? new Uint8Array()))

// A part of a copy sent to the session Drive opened: it has to follow the last byte it received.
const resumed = (fakes: Fakes, request?: HttpRequest): HttpAnswer => {
  const part = bytesOf(request?.body)
  const held = fakes.session?.reduce((sum, one) => sum + one.length, 0) ?? 0
  const [, from, to, total] = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(request?.headers?.['Content-Range'] ?? '') ?? []
  if (!fakes.session || Number(from) !== held || Number(to) - Number(from) + 1 !== part.length || Number(total) !== fakes.sessionSize) {
    return answerOf({}, 400)
  }
  fakes.chunks += 1
  fakes.session.push(part)
  if (held + part.length < fakes.sessionSize) return answerOf({}, 308, 'application/json', { Range: `bytes=0-${held + part.length - 1}` })
  const all = new Uint8Array(fakes.sessionSize)
  let at = 0
  for (const one of fakes.session) {
    all.set(one, at)
    at += one.length
  }
  fakes.session = null
  fakes.driveText = new TextDecoder().decode(all)
  return answerOf(fileFor(fakes, fakes.driveText))
}

// A Google that signs anyone in, and a Drive that holds one folder with at most one file in it.
const google = (url: URL, fakes: Fakes, request?: HttpRequest): HttpAnswer => {
  const method = request?.method ?? 'GET'
  const fileOf = (text: string) => fileFor(fakes, text)
  if (url.pathname === '/token') return answerOf({ access_token: 'access', expires_in: 3600, refresh_token: 'refresh' })
  if (url.pathname === '/revoke') return answerOf({})
  if (url.pathname === '/drive/v3/about') return answerOf({ user: { emailAddress: GOOGLE_EMAIL } })
  if (url.pathname.startsWith('/upload/session/') && method === 'PUT') return resumed(fakes, request)
  if (url.pathname.startsWith('/upload/') && url.searchParams.get('uploadType') === 'resumable') {
    fakes.session = []
    fakes.sessionSize = Number(request?.headers?.['X-Upload-Content-Length'])
    return answerOf({}, 200, 'application/json', { Location: `${GOOGLE}/upload/session/1` })
  }
  if (url.pathname.startsWith('/upload/')) {
    fakes.multiparts += 1
    // The file is the second part of the body, between its headers and the closing line.
    const [, text] = /\r\nContent-Type: application\/json\r\n\r\n([\s\S]*)\r\n--[\w-]+--\r\n$/.exec(typeof request?.body === 'string' ? request.body : '') ?? []
    if (text === undefined) return answerOf({}, 400)
    fakes.driveText = text
    return answerOf(fileOf(text))
  }
  if (url.pathname === '/drive/v3/files') {
    if (method === 'POST') return answerOf({ id: 'folder' })
    const wantsFolder = url.searchParams.get('q')?.includes('google-apps.folder')
    if (wantsFolder) return answerOf({ files: [{ id: 'folder' }] })
    return answerOf({ files: fakes.driveText === null ? [] : [fileOf(fakes.driveText)] })
  }
  if (url.pathname !== '/drive/v3/files/file' || fakes.driveText === null) return missing()
  if (url.searchParams.get('alt') !== 'media') return answerOf(fileOf(fakes.driveText))
  // Copied: under jsdom the encoder's bytes are of another realm, and would not be taken for bytes.
  return answerOf(new Uint8Array(new TextEncoder().encode(fakes.driveText)), 200, 'application/json')
}

const answerFrom = (fakes: Fakes) => (target: string, request?: HttpRequest): HttpAnswer => {
  const url = new URL(target)
  if (url.hostname.endsWith('.yahoo.com')) return yahoo(url, fakes)
  if (url.origin === TELEGRAM) return telegram(url)
  if ([TWELVE_DATA, ALPHA_VANTAGE, FINNHUB].includes(url.origin)) return backup(url, fakes)
  if (url.origin === GOOGLE) return google(url, fakes, request)
  if (url.hostname === 'financialmodelingprep.com' && url.pathname.endsWith(`/${LOGO_SYMBOL}.png`)) {
    return answerOf(LOGO_PNG, 200, 'image/png')
  }
  return missing()
}

type Over = {
  now?: number
  // The settings Drive already holds when someone signs in.
  driveHolds?: AppState
  // A doji built with no Google client.
  withoutGoogle?: boolean
}

export const makeTestDoji = ({ now = Date.now(), driveHolds, withoutGoogle = false }: Over = {}) => {
  const fakes: Fakes = { startedAt: now, driveText: driveHolds ? driveTextOf(driveHolds) : null, session: null, sessionSize: 0, chunks: 0, multiparts: 0 }
  const platform = createMemoryPorts({ now, answer: answerFrom(fakes) })
  const doji: Doji = createDoji(platform.ports, {
    version: '1.2.3',
    google: {
      client: withoutGoogle ? null : { id: 'client', secret: 'secret' },
      urls: googleUrlsFrom({ DOJI_GOOGLE_API: GOOGLE }),
      redirectUri: 'http://127.0.0.1:4790/oauth/google',
    },
    apis: { telegram: TELEGRAM, twelveData: TWELVE_DATA, alphaVantage: ALPHA_VANTAGE, finnhub: FINNHUB },
    offline: { yahoo: false, telegram: false, google: false, twelveData: false, alphaVantage: false, finnhub: false },
    testHooks: true,
    systemLanguages: () => ['en-US'],
    logError: (message, error) => console.error(message, error),
  })

  // A live price of a symbol someone is watching, delivered as the hub delivers them.
  const quote = (symbol: string, price: number): void => {
    doji.hub.push({ symbol, price, change: 1, changePercent: 0.5, time: platform.ports.clock.now(), session: 'regular', volume: null })
    platform.advance(FLUSH_MS)
  }

  // Asks doji directly, as another program would.
  const ask = (method: string, target: string, body: unknown = null) => {
    const url = new URL(target, 'http://127.0.0.1')
    return doji.api({ method, path: url.pathname, query: url.searchParams, body })
  }

  // What the Google that is faked holds.
  const googleDrive = { text: () => fakes.driveText, chunks: () => fakes.chunks, multiparts: () => fakes.multiparts }

  return { doji, platform, quote, ask, google: googleDrive }
}
