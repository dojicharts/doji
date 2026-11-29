import { existsSync } from 'node:fs'
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http'
import { resolve } from 'node:path'
import sirv from 'sirv'
import { createDoji } from '../packages/core/createDoji'
import { type GoogleErrorKind, isGoogleError } from '../packages/core/googleAuth'
import { GOOGLE_CALLBACK_PATH, googleClientFrom, googleUrlsFrom } from '../packages/core/googleClient'
import { callbackPage } from '../packages/core/googleSync'
import { withTimeout } from '../packages/core/net'
import { expectsBody, isLocalHost, isOwnRequest, parseRequestUrl } from '../packages/core/routes'
import packageJson from '../package.json' with { type: 'json' }
import { createAlertStreamRoute } from './alertStream'
import { createNodeClock } from './node/clock'
import { createNodeFiles } from './node/files'
import { createNodeHttp } from './node/http'
import { createNodeSecrets } from './node/secrets'
import { openNodeSocket } from './node/socket'
import { createNodeYahooSession } from './node/yahooSession'
import { HOST, offlineFrom, serverPort, testHooksOn } from './serverEnv'
import { createStreamRoute } from './streamRoute'

const PORT = serverPort(process.env)
const MAX_BODY_BYTES = 5 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 8000
const dataDir = resolve(process.env.DOJI_DATA_DIR ?? 'data')
const distDir = resolve('dist')

const doji = createDoji(
  {
    http: createNodeHttp(REQUEST_TIMEOUT_MS),
    openSocket: openNodeSocket,
    files: createNodeFiles(dataDir),
    secrets: createNodeSecrets(dataDir),
    clock: createNodeClock(),
    openYahooSession: createNodeYahooSession(withTimeout((url, init) => fetch(url, init), REQUEST_TIMEOUT_MS)),
  },
  {
    version: packageJson.version,
    google: {
      client: googleClientFrom(process.env),
      urls: googleUrlsFrom(process.env),
      redirectUri: `http://${HOST}:${PORT}${GOOGLE_CALLBACK_PATH}`,
    },
    apis: {
      telegram: process.env.DOJI_TELEGRAM_API ?? 'https://api.telegram.org',
      twelveData: process.env.DOJI_TWELVE_API ?? 'https://api.twelvedata.com',
      alphaVantage: process.env.DOJI_ALPHA_VANTAGE_API ?? 'https://www.alphavantage.co',
      finnhub: process.env.DOJI_FINNHUB_API ?? 'https://finnhub.io/api/v1',
    },
    offline: offlineFrom(process.env),
    testHooks: testHooksOn(process.env),
    logError: (message, error) => console.error(message, error),
  },
)

const streamRoute = createStreamRoute({ hub: doji.hub, alerts: doji.alerts })

const alertStreamRoute = createAlertStreamRoute({ bus: doji.alerts })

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
  const result = await doji.api({ method, path: url.pathname, query: url.searchParams, body })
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
    doji.finishSignIn(url.searchParams).then(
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
  doji.start()
})
