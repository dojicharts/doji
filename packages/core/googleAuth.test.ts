import { createHash } from 'node:crypto'
import { expect, test } from 'vitest'
import { type GoogleErrorKind, type GoogleFetch, createGoogleAuth, isGoogleError, pkcePair } from './googleAuth'

const URLS = { auth: 'https://auth.example/auth', token: 'https://auth.example/token', revoke: 'https://auth.example/revoke', api: 'https://api.example' }
const CLIENT = { id: 'client-id', secret: 'client-secret' }
const REDIRECT = 'http://127.0.0.1:4790/oauth/google'
const NOW = Date.parse('2026-11-27T12:00:00.000Z')

const failsWith = (kind: GoogleErrorKind) => (error: unknown) => isGoogleError(error) && error.kind === kind

const NO_HEADERS = { get: () => null }

const reply = (status: number, body: unknown) => ({ status, headers: NO_HEADERS, text: async () => JSON.stringify(body) })

const setup = (answer: GoogleFetch = async () => reply(200, { access_token: 'access-1', expires_in: 3600, refresh_token: 'refresh-1' })) => {
  const calls: { url: string; method: string; headers?: Record<string, string>; form: Record<string, string> }[] = []
  const clock = { at: NOW }
  let drawn = 0
  const returns = { opened: 0, closed: 0, address: () => REDIRECT }
  const auth = createGoogleAuth({
    client: CLIENT,
    urls: URLS,
    redirect: {
      open: async () => {
        returns.opened += 1
        return returns.address()
      },
      close: () => {
        returns.closed += 1
      },
    },
    fetch: async (url, init) => {
      calls.push({ url, method: init.method, headers: init.headers, form: Object.fromEntries(new URLSearchParams(init.body as string)) })
      return answer(url, init)
    },
    now: () => clock.at,
    randomBytes: (size) => Buffer.alloc(size, (drawn += 1)),
  })
  const startedState = async () => new URL(await auth.start()).searchParams.get('state') as string
  const callback = (state: string, extra: Record<string, string> = { code: 'code-1' }) => auth.finish(new URLSearchParams({ state, ...extra }))
  return { auth, calls, clock, startedState, callback, returns }
}

test('Should make the challenge of the PKCE example in RFC 7636', () => {
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
  expect(pkcePair(() => Buffer.from(verifier, 'base64url'))).toEqual({
    verifier,
    challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  })
})

test('Should send the person to Google asking for the files doji creates, with PKCE', async () => {
  const { auth } = setup()
  const url = new URL(await auth.start())
  const verifier = Buffer.alloc(32, 2).toString('base64url')
  expect(`${url.origin}${url.pathname}`).toBe(URLS.auth)
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id: 'client-id',
    redirect_uri: REDIRECT,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/drive.file',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    state: Buffer.alloc(16, 1).toString('base64url'),
    access_type: 'offline',
    prompt: 'consent',
  })
  expect(auth.pendingUrl()).toBe(url.toString())
})

test('Should exchange the code for tokens with the verifier it kept', async () => {
  const { startedState, callback, calls, auth } = setup()
  const state = await startedState()
  expect(await callback(state)).toEqual({ accessToken: 'access-1', expiresAt: NOW + 3_600_000, refreshToken: 'refresh-1' })
  expect(calls).toEqual([
    {
      url: URLS.token,
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      form: {
        code: 'code-1',
        client_id: 'client-id',
        client_secret: 'client-secret',
        code_verifier: Buffer.alloc(32, 2).toString('base64url'),
        grant_type: 'authorization_code',
        redirect_uri: REDIRECT,
      },
    },
  ])
  expect(auth.pendingUrl()).toBeNull()
})

test.each([
  ['another state', { state: 'wrong', code: 'code-1' }],
  ['no state', {}],
  ['a refusal that carries no state', { error: 'access_denied' }],
])('Should refuse a callback with %s and still accept the real one', async (_name, query) => {
  const { startedState, callback, calls, auth } = setup()
  const state = await startedState()
  await expect(auth.finish(new URLSearchParams(query))).rejects.toSatisfy(failsWith('invalid_state'))
  expect(auth.pendingUrl()).not.toBeNull()
  expect(calls).toEqual([])
  await callback(state)
  expect(calls).toHaveLength(1)
})

test('Should accept each sign-in only once', async () => {
  const { startedState, callback, calls } = setup()
  const state = await startedState()
  await callback(state)
  await expect(callback(state)).rejects.toSatisfy(failsWith('invalid_state'))
  expect(calls).toHaveLength(1)
})

test('Should refuse a callback when no sign-in was started', async () => {
  const { callback, calls } = setup()
  await expect(callback('anything')).rejects.toSatisfy(failsWith('invalid_state'))
  expect(calls).toEqual([])
})

test('Should forget a sign-in after ten minutes', async () => {
  const { startedState, callback, clock, auth, calls } = setup()
  const state = await startedState()
  clock.at = NOW + 10 * 60_000 - 1
  expect(auth.pendingUrl()).not.toBeNull()
  clock.at = NOW + 10 * 60_000
  expect(auth.pendingUrl()).toBeNull()
  await expect(callback(state)).rejects.toSatisfy(failsWith('invalid_state'))
  expect(calls).toEqual([])
})

test('Should keep only the newest sign-in', async () => {
  const { startedState, callback } = setup()
  const first = await startedState()
  const second = await startedState()
  expect(second).not.toBe(first)
  await expect(callback(first)).rejects.toSatisfy(failsWith('invalid_state'))
})

test('Should say when the person did not allow it', async () => {
  const { startedState, callback, calls, auth } = setup()
  await expect(callback(await startedState(), { error: 'access_denied' })).rejects.toSatisfy(failsWith('denied'))
  expect(auth.pendingUrl()).toBeNull()
  expect(calls).toEqual([])
})

test('Should fail when Google answers with another error or without a code', async () => {
  const { startedState, callback, calls } = setup()
  await expect(callback(await startedState(), { error: 'server_error' })).rejects.toSatisfy(failsWith('unavailable'))
  await expect(callback(await startedState(), {})).rejects.toSatisfy(failsWith('unavailable'))
  expect(calls).toEqual([])
})

test('Should say when it cannot reach Google or Google does not give a lasting sign-in', async () => {
  const offline = setup(async () => {
    throw new Error('no network')
  })
  await expect(offline.callback(await offline.startedState())).rejects.toSatisfy(failsWith('offline'))
  const refused = setup(async () => reply(400, { error: 'invalid_grant' }))
  await expect(refused.callback(await refused.startedState())).rejects.toSatisfy(failsWith('unavailable'))
  const short = setup(async () => reply(200, { access_token: 'access-1', expires_in: 3600 }))
  await expect(short.callback(await short.startedState())).rejects.toSatisfy(failsWith('unavailable'))
  const garbage = setup(async () => ({ status: 200, headers: NO_HEADERS, text: async () => '<html>' }))
  await expect(garbage.callback(await garbage.startedState())).rejects.toSatisfy(failsWith('unavailable'))
})

test('Should get a new access token with the refresh token', async () => {
  const { auth, calls } = setup(async () => reply(200, { access_token: 'access-2', expires_in: 100 }))
  expect(await auth.refresh('refresh-1')).toEqual({ accessToken: 'access-2', expiresAt: NOW + 100_000 })
  expect(calls[0].url).toBe(URLS.token)
  expect(calls[0].form).toEqual({
    client_id: 'client-id',
    client_secret: 'client-secret',
    grant_type: 'refresh_token',
    refresh_token: 'refresh-1',
  })
})

test('Should say when the sign-in expired, apart from other failures', async () => {
  await expect(setup(async () => reply(400, { error: 'invalid_grant' })).auth.refresh('r')).rejects.toSatisfy(failsWith('expired'))
  await expect(setup(async () => reply(400, { error: 'invalid_client' })).auth.refresh('r')).rejects.toSatisfy(failsWith('unavailable'))
  await expect(setup(async () => reply(500, {})).auth.refresh('r')).rejects.toSatisfy(failsWith('unavailable'))
  const offline = setup(async () => {
    throw new Error('no network')
  })
  await expect(offline.auth.refresh('r')).rejects.toSatisfy(failsWith('offline'))
})

test('Should ask Google to revoke the token', async () => {
  const { auth, calls } = setup(async () => reply(200, {}))
  await auth.revoke('refresh-1')
  expect(calls).toEqual([
    { url: URLS.revoke, method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, form: { token: 'refresh-1' } },
  ])
})

test('Should take a token Google no longer knows for revoked', async () => {
  const { auth } = setup(async () => reply(400, { error: 'invalid_token' }))
  await expect(auth.revoke('refresh-1')).resolves.toBeUndefined()
})

test('Should say when Google could not be reached to revoke or did not revoke', async () => {
  const offline = setup(async () => {
    throw new Error('no network')
  })
  await expect(offline.auth.revoke('refresh-1')).rejects.toSatisfy(failsWith('offline'))
  await expect(setup(async () => reply(500, {})).auth.revoke('refresh-1')).rejects.toSatisfy(failsWith('unavailable'))
  await expect(setup(async () => reply(400, { error: 'invalid_request' })).auth.revoke('refresh-1')).rejects.toSatisfy(failsWith('unavailable'))
})

test('Should not start anything without a Google client', async () => {
  let opened = 0
  const auth = createGoogleAuth({
    client: null,
    urls: URLS,
    redirect: {
      open: async () => {
        opened += 1
        return REDIRECT
      },
      close: () => undefined,
    },
    fetch: async () => reply(200, {}),
    now: () => NOW,
    randomBytes: (size) => Buffer.alloc(size),
  })
  await expect(auth.start()).rejects.toSatisfy(failsWith('not_configured'))
  expect(opened).toBe(0)
  await expect(auth.refresh('r')).rejects.toSatisfy(failsWith('not_configured'))
})

test('Should refuse the return of a sign-in that was called off', async () => {
  const { startedState, callback, calls, auth } = setup()
  const state = await startedState()
  auth.cancel()
  expect(auth.pendingUrl()).toBeNull()
  await expect(callback(state)).rejects.toSatisfy(failsWith('invalid_state'))
  expect(calls).toEqual([])
})

test('Should send Google back to the address opened for the sign-in, and exchange the code with it', async () => {
  const { auth, calls, returns, callback } = setup()
  let count = 0
  returns.address = () => `http://127.0.0.1:${5000 + (count += 1)}/oauth/google`
  const first = new URL(await auth.start())
  expect(first.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:5001/oauth/google')
  const second = new URL(await auth.start())
  expect(second.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:5002/oauth/google')
  await callback(second.searchParams.get('state') as string)
  expect(calls[0].form.redirect_uri).toBe('http://127.0.0.1:5002/oauth/google')
  expect(returns.opened).toBe(2)
})

test('Should close the return address when the sign-in is cancelled, and not when it is finished', async () => {
  const { startedState, callback, auth, returns } = setup()
  await callback(await startedState())
  expect(returns.closed).toBe(0)
  await startedState()
  auth.cancel()
  expect(returns.closed).toBe(1)
})

test('Should keep the sign-in waiting after a return of another state', async () => {
  const { startedState, callback, auth, returns, calls } = setup()
  const state = await startedState()
  await expect(callback('another')).rejects.toSatisfy(failsWith('invalid_state'))
  expect(auth.pendingUrl()).not.toBeNull()
  expect(returns.closed).toBe(0)
  await callback(state)
  expect(calls).toHaveLength(1)
})
