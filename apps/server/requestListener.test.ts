import { type IncomingHttpHeaders, type OutgoingHttpHeaders, type Server, createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, test } from 'vitest'
import { createDoji } from '../../packages/core/createDoji'
import { googleUrlsFrom } from '../../packages/core/googleClient'
import { answerOf, createMemoryPorts } from '../../packages/core/memoryPorts'
import { createRequestListener } from './requestListener'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

const servers: Server[] = []

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((done) => {
          server.closeAllConnections()
          server.close(() => done())
        }),
    ),
  )
})

type Answer = { status: number; headers: IncomingHttpHeaders; body: Buffer }

const open = async ({ built = true }: { built?: boolean } = {}) => {
  const platform = createMemoryPorts({
    answer: (url) => (url.startsWith('https://financialmodelingprep.com/') ? answerOf(PNG, 200, 'image/png') : answerOf({}, 404)),
  })
  const doji = createDoji(platform.ports, {
    version: '1.2.3',
    google: { client: { id: 'client', secret: 'secret' }, urls: googleUrlsFrom({}), redirectUri: 'http://127.0.0.1/oauth/google' },
    apis: {
      telegram: 'https://telegram.test',
      twelveData: 'https://twelve.test',
      alphaVantage: 'https://alpha.test',
      finnhub: 'https://finnhub.test',
    },
    offline: { yahoo: false, telegram: false, google: false, twelveData: false, alphaVantage: false, finnhub: false },
    testHooks: false,
    logError: () => undefined,
  })
  const served: string[] = []
  const server = createServer(
    createRequestListener({
      doji,
      serveStatic: (req, res, next) => {
        served.push(req.url ?? '')
        if (req.url !== '/') return next()
        res.end('the app')
      },
      isBuilt: () => built,
    }),
  )
  servers.push(server)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo

  const ask = (path: string, { method = 'GET', headers = {}, body }: { method?: string; headers?: OutgoingHttpHeaders; body?: string } = {}) =>
    new Promise<Answer>((resolve, reject) => {
      const sent = request({ host: '127.0.0.1', port, path, method, headers }, (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }))
      })
      sent.on('error', reject)
      sent.end(body)
    })

  return { ask, served }
}

const jsonOf = ({ body }: Answer): unknown => JSON.parse(body.toString('utf8'))

test('Should refuse a request that names another host', async () => {
  const { ask } = await open()
  const answer = await ask('/api/state', { headers: { Host: 'evil.example' } })
  expect([answer.status, jsonOf(answer)]).toEqual([403, { error: 'forbidden' }])
})

test('Should refuse an API request that comes from another site', async () => {
  const { ask } = await open()
  const answer = await ask('/api/state', { headers: { 'Sec-Fetch-Site': 'cross-site' } })
  expect([answer.status, jsonOf(answer)]).toEqual([403, { error: 'forbidden' }])
  expect((await ask('/api/state', { headers: { 'Sec-Fetch-Site': 'same-origin' } })).status).toBe(200)
})

test('Should refuse a save whose body is not JSON', async () => {
  const { ask } = await open()
  const answer = await ask('/api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{' })
  expect([answer.status, jsonOf(answer)]).toEqual([400, { error: 'invalid_body' }])
})

test('Should answer a return from Google it did not ask for with a page that runs nothing', async () => {
  const { ask } = await open()
  const answer = await ask('/oauth/google?state=nobody&code=code', { headers: { 'Sec-Fetch-Site': 'cross-site' } })
  expect(answer.status).toBe(400)
  expect(answer.headers['content-type']).toBe('text/html; charset=utf-8')
  expect(answer.headers['content-security-policy']).toBe("default-src 'none'; style-src 'unsafe-inline'")
  expect(answer.body.toString('utf8')).toContain('<')
})

test('Should send a logo as the image it is, to be kept for a day', async () => {
  const { ask } = await open()
  const answer = await ask('/api/logo?symbol=AAPL')
  expect(answer.status).toBe(200)
  expect(answer.headers['content-type']).toBe('image/png')
  expect(answer.headers['cache-control']).toBe('private, max-age=86400')
  expect(answer.headers['x-content-type-options']).toBe('nosniff')
  expect([...answer.body]).toEqual([...PNG])
})

test('Should answer the API in JSON that is not kept', async () => {
  const { ask } = await open()
  const answer = await ask('/api/nothing')
  expect([answer.status, jsonOf(answer)]).toEqual([404, { error: 'not_found' }])
  expect(answer.headers['cache-control']).toBe('no-store')
})

test('Should refuse a stream that asks for nothing', async () => {
  const { ask } = await open()
  const answer = await ask('/api/stream')
  expect([answer.status, jsonOf(answer)]).toEqual([400, { error: 'invalid_symbols' }])
})

test('Should leave what is not of the API to the files of the app', async () => {
  const { ask, served } = await open()
  expect((await ask('/')).body.toString('utf8')).toBe('the app')
  const missing = await ask('/nothing.js')
  expect([missing.status, missing.body.toString('utf8')]).toEqual([404, 'Not found'])
  expect(served).toEqual(['/', '/nothing.js'])
})

test('Should say that the app is not built when there are no files to give', async () => {
  const { ask } = await open({ built: false })
  expect((await ask('/')).status).toBe(200)
  expect((await ask('/nothing.js')).body.toString('utf8')).toBe('The app is not built. Run "npm start" or use "npm run dev".')
})
