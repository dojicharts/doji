// doji's server over the simulated market: the real core, request listener and built files, on a temporary data folder
// and a free port of 127.0.0.1. Nothing goes out to the network.
//   tsx scripts/perf/server.ts [--dist <folder>] [--profile full|series] [--timeframe D|W|M] [--serve]
// Without --serve, the folder is the one of --data, and the measuring script stops it. With --serve, it makes its own
// folder, deletes it on Ctrl+C and can be used to look at the app or take screenshots of it.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sirv from 'sirv'
import { DEFAULT_APIS, createDoji } from '../../packages/core/createDoji'
import { googleUrlsFrom } from '../../packages/core/googleClient'
import type { Http, OpenSocket, SocketEvent } from '../../packages/core/ports'
import type { Timeframe } from '../../packages/shared/types'
import { createNodeClock } from '../../apps/server/node/clock'
import { createNodeFiles } from '../../apps/server/node/files'
import { createNodeSecrets } from '../../apps/server/node/secrets'
import { createRequestListener } from '../../apps/server/requestListener'
import { built, oneOf } from './args'
import { type TickMode, createMarket } from './market'
import { PROFILES, perfState } from './state'

// Yahoo does not answer at once either.
const ANSWER_MS = 20

const { values } = parseArgs({
  options: {
    dist: { type: 'string', default: 'dist' },
    data: { type: 'string' },
    profile: { type: 'string', default: 'full' },
    timeframe: { type: 'string', default: 'D' },
    serve: { type: 'boolean', default: false },
  },
})
const dist = built('dist', values.dist, 'index.html')

const market = createMarket()

const http: Http = async (url) => {
  await new Promise((answer) => setTimeout(answer, ANSWER_MS))
  const { status, type, body } = market.answer(url)
  const bytes = (): Uint8Array<ArrayBuffer> => (typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body))
  const text = (): string => (typeof body === 'string' ? body : new TextDecoder().decode(body))
  return {
    status,
    headers: { get: (name) => (name.toLowerCase() === 'content-type' ? type : null) },
    json: async () => JSON.parse(text()) as unknown,
    text: async () => text(),
    arrayBuffer: async () => bytes().buffer,
  }
}

const openSocket: OpenSocket = () => {
  const listeners: Record<'open' | 'message' | 'close' | 'error', ((event: SocketEvent) => void)[]> = { open: [], message: [], close: [], error: [] }
  const stream = market.openStream((data) => listeners.message.forEach((listener) => listener({ data })))
  setTimeout(() => listeners.open.forEach((listener) => listener({})), 10)
  return { send: stream.receive, close: stream.close, addEventListener: (type, listener) => void listeners[type].push(listener) }
}

const dir = values.data ?? (await mkdtemp(join(tmpdir(), 'doji-perf-')))
await writeFile(join(dir, 'state.json'), JSON.stringify(perfState(market, oneOf('profile', values.profile, PROFILES), oneOf<Timeframe>('timeframe', values.timeframe, ['D', 'W', 'M']))))

const doji = createDoji(
  {
    http,
    openSocket,
    files: createNodeFiles(dir),
    secrets: createNodeSecrets(dir),
    clock: createNodeClock(),
    openYahooSession: async () => ({ crumb: 'perfcrumb', headers: {} }),
  },
  {
    version: '0.0.0',
    google: { client: null, urls: googleUrlsFrom({}) },
    apis: DEFAULT_APIS,
    offline: { yahoo: false, telegram: true, google: true, twelveData: true, alphaVantage: true, finnhub: true },
    testHooks: false,
    logError: (message, error) => console.error(message, error),
  },
)

// Served as apps/server does, so that what changes there is measured too.
const serveStatic = sirv(dist, { single: true, dev: true })
const listener = createRequestListener({ doji, serveStatic, isBuilt: () => true })

const server = createServer((req, res) => {
  if (!req.url?.startsWith('/__perf')) return listener(req, res)
  const asked = new URL(req.url, 'http://perf').searchParams
  if (asked.has('rate')) market.setTicks(Number(asked.get('rate')), (asked.get('mode') as TickMode | null) ?? 'with-active')
  if (asked.has('gc')) (globalThis as { gc?: () => void }).gc?.()
  res.end(JSON.stringify({ ...market.stats(), cpu: process.cpuUsage(), memory: process.memoryUsage() }))
})

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address() as { port: number }
  console.log(`PORT ${port}`)
  if (values.serve) console.log(`doji with the simulated market at http://127.0.0.1:${port} (Ctrl+C to stop)`)
  doji.start()
})

const stop = (): void => {
  server.close()
  if (!values.data) void rm(dir, { recursive: true, force: true, maxRetries: 5 }).finally(() => process.exit(0))
  else process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
