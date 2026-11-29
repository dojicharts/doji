// The two ways the interface reaches a doji, for the tests that must hold for both.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { vi } from 'vitest'
import type { Doji } from '../../packages/core/createDoji'
import { createRequestListener } from '../../server/requestListener'
import type { DojiClient } from '../api/client'
import { createHttpClient } from '../api/httpClient'
import { createInProcessClient } from '../api/inProcessClient'
import { createEventSource } from './eventSource'

export type Connected = { client: DojiClient; close: () => Promise<void> }

export type Connect = (doji: Doji) => Promise<Connected>

// Lets the streams the interface has just left close.
const settled = () => new Promise<void>((done) => setTimeout(done, 0))

// The server of this repository on a free port, and the two ways of a browser to ask it.
const overHttp: Connect = async (doji) => {
  const server = createServer(createRequestListener({ doji, serveStatic: (_req, _res, next) => next(), isBuilt: () => false }))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const send = globalThis.fetch
  const streams: { close: () => void }[] = []
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => send(new URL(path, base), init))
  vi.stubGlobal('EventSource', createEventSource(base, streams))
  return {
    client: createHttpClient(),
    close: async () => {
      await settled()
      streams.forEach((stream) => stream.close())
      server.closeAllConnections()
      await new Promise<void>((done) => server.close(() => done()))
      vi.unstubAllGlobals()
    },
  }
}

// Nothing to reach: whatever asks the network fails the test, even if it caught the error.
const inTheSameProcess: Connect = async (doji) => {
  const reached: string[] = []
  vi.stubGlobal('fetch', async (target: unknown) => {
    reached.push(`fetch ${String(target)}`)
    throw new Error('no network')
  })
  vi.stubGlobal(
    'EventSource',
    class {
      constructor(url: string) {
        reached.push(`EventSource ${url}`)
        throw new Error('no network')
      }
    },
  )
  return {
    client: createInProcessClient(doji),
    close: async () => {
      await settled()
      vi.unstubAllGlobals()
      if (reached.length > 0) throw new Error(`The client reached outside: ${reached.join(', ')}`)
    },
  }
}

export const OVER_HTTP = 'over HTTP'

export const CONNECTIONS: [string, Connect][] = [
  [OVER_HTTP, overHttp],
  ['in the same process', inTheSameProcess],
]
