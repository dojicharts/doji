import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Doji } from '../../packages/core/createDoji'
import { type GoogleErrorKind, isGoogleError } from '../../packages/core/googleAuth'
import { GOOGLE_CALLBACK_PATH } from '../../packages/core/googleClient'
import { callbackPage } from '../../packages/core/googleSync'
import { expectsBody, isLocalHost, isOwnRequest, parseRequestUrl } from '../../packages/core/routes'
import { createAlertStreamRoute } from './alertStream'
import { createStreamRoute } from './streamRoute'

type ListenerDeps = {
  doji: Pick<Doji, 'api' | 'hub' | 'alerts' | 'finishSignIn'>
  // The files of the app: calls `next` when there is none to give.
  serveStatic: (req: IncomingMessage, res: ServerResponse, next: () => void) => void
  isBuilt: () => boolean
}

const MAX_BODY_BYTES = 5 * 1024 * 1024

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

// What the server does with each request, apart from its start-up so that tests can run it over any doji.
export const createRequestListener = ({ doji, serveStatic, isBuilt }: ListenerDeps) => {
  const streamRoute = createStreamRoute({ hub: doji.hub, alerts: doji.alerts })

  const alertStreamRoute = createAlertStreamRoute({ bus: doji.alerts })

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
        isBuilt() ? 'Not found' : 'The app is not built. Run "npm start" or use "npm run dev".',
      ),
    )
  }

  return (req: IncomingMessage, res: ServerResponse): void => {
    try {
      handleRequest(req, res)
    } catch {
      if (!res.headersSent) sendJson(res, 500, { error: 'internal' })
    }
  }
}
