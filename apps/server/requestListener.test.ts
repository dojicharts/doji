import { type IncomingHttpHeaders, type OutgoingHttpHeaders, type Server, createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, test } from 'vitest'
import { type Doji, createDoji } from '../../packages/core/createDoji'
import { googleUrlsFrom } from '../../packages/core/googleClient'
import { answerOf, createMemoryPorts } from '../../packages/core/memoryPorts'
import { themeUi } from '../../packages/shared/themeUi'
import { DEFAULT_STATE } from '../../packages/shared/types'
import { createRequestListener } from './requestListener'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const GOOGLE = 'https://google.test'
const EMAIL = 'ana@example.com'
const CODE = '4%2F0AFAKE-CODE'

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

// What the fake Google does when doji exchanges the code of a sign-in.
type Exchange = 'ok' | 'cut' | 'fails'

const open = async ({ built = true, exchange = 'ok', over = {} }: { built?: boolean; exchange?: Exchange; over?: Partial<Doji> } = {}) => {
  const platform = createMemoryPorts({
    answer: (url) => {
      if (url.startsWith('https://financialmodelingprep.com/')) return answerOf(PNG, 200, 'image/png')
      if (url === `${GOOGLE}/token`) {
        if (exchange === 'cut') throw new Error('connection reset')
        if (exchange === 'fails') return answerOf({ error: 'internal_failure' }, 500)
        return answerOf({ access_token: 'access', expires_in: 3600, refresh_token: 'refresh' })
      }
      if (url.startsWith(`${GOOGLE}/drive/v3/about`)) return answerOf({ user: { emailAddress: EMAIL } })
      return answerOf({}, 404)
    },
  })
  const doji = createDoji(platform.ports, {
    version: '1.2.3',
    google: {
      client: { id: 'client', secret: 'secret' },
      urls: googleUrlsFrom({ DOJI_GOOGLE_API: GOOGLE }),
      redirectUri: 'http://127.0.0.1/oauth/google',
    },
    apis: {
      telegram: 'https://telegram.test',
      twelveData: 'https://twelve.test',
      alphaVantage: 'https://alpha.test',
      finnhub: 'https://finnhub.test',
    },
    offline: { yahoo: false, telegram: false, google: false, twelveData: false, alphaVantage: false, finnhub: false },
    testHooks: false,
    systemLanguages: () => ['en-US'],
    logError: () => undefined,
  })
  const served: string[] = []
  const server = createServer(
    createRequestListener({
      doji: { ...doji, ...over },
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

  // The state Google is to send back with its answer to a sign-in just begun.
  const beginSignIn = async (): Promise<string> => {
    const { url } = jsonOf(await ask('/api/google/sign-in', { method: 'POST' })) as { url: string }
    return new URL(url).searchParams.get('state') ?? ''
  }

  return { ask, served, beginSignIn, ...platform }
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

// As a browser comes back from Google: another site sends it.
const FROM_GOOGLE = { 'Sec-Fetch-Site': 'cross-site' }

const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
}

const expectSentTo = (answer: Answer, location: string): void => {
  expect([answer.status, answer.headers.location, answer.body.toString('utf8')]).toEqual([303, location, ''])
  expect(answer.headers['cache-control']).toBe('no-store')
  expect(answer.headers['referrer-policy']).toBe('no-referrer')
}

test.each<[string, Exchange, (state: string) => string, string, string]>([
  ['access is refused', 'ok', (state) => `error=access_denied&state=${state}`, 'denied', 'Sign-in cancelled'],
  ['the state is made up', 'ok', () => `code=${CODE}&state=nobody`, 'expired', 'This sign-in link has expired'],
  ['the connection is cut', 'cut', (state) => `code=${CODE}&state=${state}`, 'offline', "Couldn't reach Google"],
  ['Google fails', 'fails', (state) => `code=${CODE}&state=${state}`, 'unavailable', "Google didn't finish the sign-in"],
  ['Google answers another error', 'ok', (state) => `error=server_error&state=${state}`, 'unavailable', "Google didn't finish the sign-in"],
  ['Google sends no code', 'ok', (state) => `state=${state}`, 'unavailable', "Google didn't finish the sign-in"],
])('Should send a return from Google where %s on to a page that says so', async (_name, exchange, query, result, title) => {
  const { ask, beginSignIn } = await open({ exchange })
  const back = await ask(`/oauth/google?${query(await beginSignIn())}`, { headers: FROM_GOOGLE })
  const location = `/oauth/google/done?result=${result}`
  expectSentTo(back, location)
  const shown = await ask(location, { headers: FROM_GOOGLE })
  expect(shown.status).toBe(200)
  expect(shown.headers).toMatchObject(PAGE_HEADERS)
  expect(shown.body.toString('utf8')).toContain(`<h1>${title}</h1>`)
  // Reloading the address shows the same.
  const again = await ask(location)
  expect([again.status, again.body.toString('utf8')]).toEqual([200, shown.body.toString('utf8')])
  expect(again.headers).toMatchObject(PAGE_HEADERS)
  expect(jsonOf(await ask('/api/google'))).toMatchObject({ email: null })
})

test('Should open the app after a sign-in that ends well, and take the same return again for an expired one', async () => {
  const { ask, beginSignIn } = await open()
  const address = `/oauth/google?code=${CODE}&state=${await beginSignIn()}`
  expectSentTo(await ask(address, { headers: FROM_GOOGLE }), '/')
  expect(jsonOf(await ask('/api/google'))).toMatchObject({ email: EMAIL })
  expectSentTo(await ask(address, { headers: FROM_GOOGLE }), '/oauth/google/done?result=expired')
  expect(jsonOf(await ask('/api/google'))).toMatchObject({ email: EMAIL })
  const shown = await ask('/oauth/google/done?result=ok')
  expect(shown.status).toBe(200)
  expect(shown.body.toString('utf8')).toContain(`doji will keep your settings in your Drive as ${EMAIL}.`)
})

test('Should take a sign-in begun more than ten minutes ago for an expired one', async () => {
  const { ask, beginSignIn, advance, asked } = await open()
  const state = await beginSignIn()
  advance(10 * 60_000)
  expectSentTo(await ask(`/oauth/google?code=${CODE}&state=${state}`), '/oauth/google/done?result=expired')
  expect(asked).toEqual([])
})

test.each([
  '/oauth/google/done',
  '/oauth/google/done?result=',
  '/oauth/google/done?result=nothing',
  '/oauth/google/done?result=OK',
  '/oauth/google/done?result=ok',
])('Should go to the app from %s, with nobody signed in', async (address) => {
  const { ask } = await open()
  expectSentTo(await ask(address), '/')
})

test('Should give the page the colours of the theme saved in doji', async () => {
  const { ask, ports } = await open()
  await ports.files.write('state.json', JSON.stringify({ ...DEFAULT_STATE, theme: 'light' }), { flushed: false })
  const page = (await ask('/oauth/google/done?result=denied')).body.toString('utf8')
  expect(page).toContain(`--bg: ${themeUi.light.bg};`)
  expect(page).not.toContain('prefers-color-scheme')
})

test('Should still show the page when the settings cannot be read, in the colours the system asks for', async () => {
  const { ask, ports } = await open()
  await ports.files.write('state.json', '{', { flushed: false })
  const answer = await ask('/oauth/google/done?result=denied')
  expect(answer.status).toBe(200)
  expect(answer.body.toString('utf8')).toContain('prefers-color-scheme: dark')
})

test('Should write the page in the language the browser asks for', async () => {
  const { ask } = await open()
  const spanish = await ask('/oauth/google/done?result=denied', { headers: { 'Accept-Language': 'fr;q=0.4, es-ES;q=0.9' } })
  expect(spanish.body.toString('utf8')).toContain('<html lang="es">')
  const english = await ask('/oauth/google/done?result=denied', { headers: { 'Accept-Language': 'pt-BR' } })
  expect(english.body.toString('utf8')).toContain('<html lang="en">')
  const none = await ask('/oauth/google/done?result=denied')
  expect(none.body.toString('utf8')).toContain('<html lang="en">')
})

test('Should go to the app when the page cannot be made', async () => {
  const { ask } = await open({ over: { returnPage: () => Promise.reject(new Error('cannot read')) } })
  expectSentTo(await ask('/oauth/google/done?result=denied'), '/')
})

test('Should refuse the return and its page to a request that names another host', async () => {
  const { ask } = await open()
  const headers = { Host: 'evil.example' }
  const answers = await Promise.all(['/oauth/google?code=code&state=state', '/oauth/google/done?result=denied'].map((path) => ask(path, { headers })))
  expect(answers.map((answer) => answer.status)).toEqual([403, 403])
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
