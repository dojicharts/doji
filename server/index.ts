import { existsSync } from 'node:fs'
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http'
import { resolve } from 'node:path'
import sirv from 'sirv'
import packageJson from '../package.json' with { type: 'json' }
import { tradesOnWeekends } from '../shared/indicatorAlerts'
import { alertMessage } from '../packages/core/alertMessage'
import { createAlertMonitor, followSaves } from '../packages/core/alertMonitor'
import { createAlertBus } from '../packages/core/alertBus'
import { createAlertStreamRoute } from './alertStream'
import { folder, jsonFile } from '../packages/core/files'
import { createNodeClock } from './node/clock'
import { createNodeFiles } from './node/files'
import { createNodeHttp } from './node/http'
import { createNodeSecrets } from './node/secrets'
import { openNodeSocket } from './node/socket'
import { createNodeYahooSession } from './node/yahooSession'
import { createHistoryCache } from '../packages/core/historyCache'
import { createLiveHub } from '../packages/core/liveHub'
import { withTimeout } from '../packages/core/net'
import { LOGO_SOURCES_VERSION, fallbackLogoUrl, finnhubLogoUrl, isUsableLogo } from '../packages/core/logoSources'
import { createImageFetcher, createLogoStore } from '../packages/core/logoStore'
import { createEarningsSource } from '../packages/core/provider/earnings'
import { type DataProvider, createYahooProvider, providerError } from '../packages/core/provider/yahoo'
import { createYahooStream } from '../packages/core/provider/yahooStream'
import { createQuoteCache } from '../packages/core/quoteCache'
import { newId, randomBytes } from '../packages/core/random'
import { createApi, expectsBody, isLocalHost, isOwnRequest, parseRequestUrl } from '../packages/core/routes'
import { type GoogleErrorKind, createGoogleAuth, isGoogleError } from '../packages/core/googleAuth'
import { GOOGLE_CALLBACK_PATH, googleClientFrom, googleUrlsFrom } from '../packages/core/googleClient'
import { createDrive } from '../packages/core/googleDrive'
import { callbackPage, createGoogleSync, trackSaves } from '../packages/core/googleSync'
import { type StateStore, createStateStore } from '../packages/core/stateStore'
import { createStreamRoute } from './streamRoute'
import { createTelegram } from '../packages/core/telegram'
import { HOST, serverPort, testHooksOn } from './serverEnv'
import { createWatchMetrics } from '../packages/core/watchMetrics'
import { createProfileSource } from '../packages/core/provider/profile'
import { createTwelveData } from '../packages/core/provider/twelveData'
import { createBackupHistory } from '../packages/core/backupHistory'
import { createBackupKey } from '../packages/core/backupKey'
import { createNewsCache } from '../packages/core/newsCache'
import { createYahooSummary } from '../packages/core/provider/yahooSummary'

const PORT = serverPort(process.env)
const MAX_BODY_BYTES = 5 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 8000
const dataDir = resolve(process.env.DOJI_DATA_DIR ?? 'data')
const distDir = resolve('dist')
const files = createNodeFiles(dataDir)
const secrets = createNodeSecrets(dataDir)
const clock = createNodeClock()
const timers = { setTimer: clock.setTimer, clearTimer: clock.clearTimer }
const today = (): Date => new Date(clock.now())
const http = createNodeHttp(REQUEST_TIMEOUT_MS)

const unreachable = async (): Promise<never> => {
  throw new Error('offline')
}

// What DOJI_OFFLINE cuts off: Yahoo and the logos. Telegram and Google follow it too, unless their address is changed
// for a test.
const publicHttp = process.env.DOJI_OFFLINE ? unreachable : http

const fetchLogo = createImageFetcher(publicHttp)

const yahoo = createYahooProvider({
  fetch: publicHttp,
  sleep: (ms) => new Promise((done) => clock.setTimer(done, ms)),
  now: today,
})

const testYahoo = { down: false }

const provider: DataProvider = testHooksOn(process.env)
  ? {
      ...yahoo,
      history: async (symbol, fromDate) => {
        if (testYahoo.down) throw providerError('unavailable', 'Yahoo is down for the test')
        return yahoo.history(symbol, fromDate)
      },
    }
  : yahoo

const backupKey = createBackupKey({ store: secrets('backup') })

const twelveData = createTwelveData({
  fetch: http,
  apiUrl: process.env.DOJI_TWELVE_API ?? 'https://api.twelvedata.com',
  key: backupKey.get,
})

const quotes = createQuoteCache({ fetch: provider.quotes, now: today })

const stateStore = createStateStore(files, today)

const telegram = createTelegram({
  fetch: process.env.DOJI_OFFLINE && !process.env.DOJI_TELEGRAM_API ? unreachable : http,
  apiUrl: process.env.DOJI_TELEGRAM_API ?? 'https://api.telegram.org',
  store: secrets('telegram'),
})

const googleFetch = process.env.DOJI_OFFLINE && !process.env.DOJI_GOOGLE_API ? unreachable : http

const googleClient = googleClientFrom(process.env)

const googleUrls = googleUrlsFrom(process.env)

const googleSync = createGoogleSync({
  client: googleClient,
  auth: createGoogleAuth({
    client: googleClient,
    urls: googleUrls,
    redirectUri: `http://${HOST}:${PORT}${GOOGLE_CALLBACK_PATH}`,
    fetch: googleFetch,
    now: clock.now,
    randomBytes,
  }),
  makeDrive: (token) => createDrive({ fetch: googleFetch, api: googleUrls.api, token }),
  local: stateStore,
  store: secrets('google'),
  base: jsonFile(files, 'google-synced.json'),
  version: packageJson.version,
  onReplaced: (state) => alertMonitor.stateSaved(state),
  now: clock.now,
  ...timers,
})

const trackedState = trackSaves(stateStore, { beforeSave: () => googleSync.beforeSave(), saved: () => googleSync.localChanged() })

const alertBus = createAlertBus()

const historyCache = createHistoryCache({ provider, files: folder(files, 'cache'), now: today })

const alertMonitor = createAlertMonitor({
  read: trackedState.read,
  save: trackedState.save,
  join: (symbols, send) => liveHub.join(symbols, send),
  quotes: (symbols) => quotes.get(symbols),
  closes: async (symbol) => {
    const history = await historyCache.get(symbol)
    const last = history.bars.at(-1)
    if (!last) return null
    const days = history.bars.map((bar) => bar.time)
    return { closes: history.bars.map((bar) => bar.close), lastDay: last.time, timezone: history.timezone, everyDay: tradesOnWeekends(days) }
  },
  announce: (alerts) => {
    alertBus.publish(alerts)
    alerts.forEach((alert) => {
      telegram.send(alertMessage(alert)).catch(() => undefined)
    })
  },
  now: today,
  every: clock.every,
  newId,
})

const watchedState: StateStore = {
  read: async () => {
    googleSync.freshen()
    return trackedState.read()
  },
  save: followSaves(trackedState.save, (state) => alertMonitor.stateSaved(state)),
}

const summary = createYahooSummary({
  fetch: publicHttp,
  openSession: createNodeYahooSession(
    process.env.DOJI_OFFLINE ? unreachable : withTimeout((url, init) => fetch(url, init), REQUEST_TIMEOUT_MS),
  ),
})

const api = createApi({
  history: historyCache,
  metrics: createWatchMetrics({ history: historyCache }),
  provider: { ...provider, quotes: quotes.get },
  state: watchedState,
  google: googleSync,
  telegram,
  ...(testHooksOn(process.env) ? { testPrices: (prices: Record<string, number>) => alertMonitor.check(prices) } : {}),
  news: createNewsCache({ fetchNews: provider.news, now: today }),
  backupKey,
  backup: createBackupHistory({ backup: twelveData, now: today }),
  ...(testHooksOn(process.env)
    ? {
        testYahoo: (down: boolean) => {
          testYahoo.down = down
        },
      }
    : {}),
  profiles: createProfileSource({
    summary,
    now: today,
    store: jsonFile(files, 'cache/profiles.json'),
  }),
  earnings: createEarningsSource({
    summary,
    now: today,
    store: jsonFile(files, 'cache/earnings.json'),
  }),
  logos: createLogoStore({
    sources: [finnhubLogoUrl, provider.logoUrl, fallbackLogoUrl],
    fetchImage: async (url) => {
      const logo = await fetchLogo(url)
      return logo && isUsableLogo(url, logo) ? logo : null
    },
    files: folder(files, 'cache/logos'),
    now: today,
    version: LOGO_SOURCES_VERSION,
  }),
})

const liveHub = createLiveHub({ now: clock.now, watch: (symbols) => liveStream?.setSymbols(symbols), ...timers })

const liveStream = process.env.DOJI_OFFLINE
  ? null
  : createYahooStream({
      connect: openNodeSocket,
      onTick: liveHub.push,
      onError: (error) => console.error('Could not read a live price from Yahoo:', error),
      ...timers,
    })

const streamRoute = createStreamRoute({ hub: liveHub, alerts: alertBus })

const alertStreamRoute = createAlertStreamRoute({ bus: alertBus })

const serveStatic = sirv(distDir, { single: true, dev: true })

const sendJson = (res: ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

const sendText = (res: ServerResponse, status: number, text: string): void => {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end(text)
}

const sendCallbackPage = (res: ServerResponse, failure: GoogleErrorKind | null): void => {
  res.writeHead(failure ? 400 : 200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
  })
  res.end(callbackPage(failure))
}

const readBody = (req: IncomingMessage): Promise<unknown> =>
  new Promise((done, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('body_too_large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        done(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('invalid_json'))
      }
    })
    req.on('error', reject)
  })

const handleApi = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> => {
  const method = req.method ?? 'GET'
  const body = expectsBody(method) ? await readBody(req).catch(() => undefined) : null
  if (body === undefined) {
    sendJson(res, 400, { error: 'invalid_body' })
    return
  }
  const result = await api({ method, path: url.pathname, query: url.searchParams, body })
  if ('image' in result) {
    res.writeHead(200, {
      'Content-Type': result.image.contentType,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(result.image.bytes)
    return
  }
  sendJson(res, result.status, result.body)
}

const handleRequest = (req: IncomingMessage, res: ServerResponse): void => {
  if (!isLocalHost(req.headers.host)) {
    sendJson(res, 403, { error: 'forbidden' })
    return
  }
  const url = parseRequestUrl(req.url)
  if (!url) {
    sendJson(res, 400, { error: 'invalid_request' })
    return
  }
  // Google sends the browser back here from its own site, so this cannot live under /api/.
  if (url.pathname === GOOGLE_CALLBACK_PATH && req.method === 'GET') {
    googleSync.finishSignIn(url.searchParams).then(
      () => sendCallbackPage(res, null),
      (error: unknown) => sendCallbackPage(res, isGoogleError(error) ? error.kind : 'unavailable'),
    )
    return
  }
  if (url.pathname.startsWith('/api/') && !isOwnRequest(req.headers['sec-fetch-site'])) {
    sendJson(res, 403, { error: 'forbidden' })
    return
  }
  if (url.pathname === '/api/stream' && req.method === 'GET') {
    streamRoute(req, res, url.searchParams)
    return
  }
  if (url.pathname === '/api/alerts/stream' && req.method === 'GET') {
    alertStreamRoute(req, res)
    return
  }
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch(() => sendJson(res, 500, { error: 'internal' }))
    return
  }
  serveStatic(req, res, () =>
    sendText(
      res,
      404,
      existsSync(distDir) ? 'Not found' : 'The app is not built. Run "npm start" or use "npm run dev".',
    ),
  )
}

const server = createServer((req, res) => {
  try {
    handleRequest(req, res)
  } catch {
    if (!res.headersSent) sendJson(res, 500, { error: 'internal' })
  }
})

server.on('error', (error) => {
  console.error(`Could not start on http://${HOST}:${PORT}: ${error.message}`)
  process.exit(1)
})

server.listen(PORT, HOST, () => {
  console.log(`doji at http://${HOST}:${PORT}`)
  console.log(`data in ${dataDir}`)
  alertMonitor.start().catch(() => undefined)
  googleSync.start().catch(() => undefined)
})
