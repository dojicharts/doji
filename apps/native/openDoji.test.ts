import { expect, test } from 'vitest'
import { DEFAULT_APIS } from '../../packages/core/createDoji'
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, googleUrlsFrom } from '../../packages/core/googleClient'
import { richState } from '../../packages/shared/stateSamples'
import { answerOf, createMemoryAlertWatch, createMemoryPorts } from '../../packages/core/memoryPorts'
import type { DesktopApi } from '../../packages/ui/api/client'
import type { Ports } from '../../packages/core/ports'
import { type Launch, dataFolderOf, dojiOptionsFor, openDoji } from './openDoji'
import { createPendingWork } from './pendingWork'

const MAC: Launch = { system: 'macos', home: '/Users/ana', env: {}, dataDir: null, offline: false, testHooks: false, googleApi: null }

const inEnglish = (launch: Launch) => ({ ...dojiOptionsFor(launch, '0.1.0'), systemLanguages: () => ['en-US'] })

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

const opened = (change: (ports: Ports) => Ports = (ports) => ports, launch: Launch = MAC) => {
  const memory = createMemoryPorts()
  const work = createPendingWork()
  const { client } = openDoji(change(memory.ports), inEnglish(launch), work)
  return { client, work, memory }
}

test('Should keep the data where DOJI_DATA_DIR says', () => {
  expect(dataFolderOf({ ...MAC, dataDir: '/tmp/doji-prueba' })).toBe('/tmp/doji-prueba')
})

test('Should keep the data in the folder of the system otherwise', () => {
  expect(dataFolderOf(MAC)).toBe('/Users/ana/Library/Application Support/doji')
  expect(dataFolderOf({ ...MAC, system: 'linux', home: '/home/ana', env: { XDG_DATA_HOME: '/share' } })).toBe('/share/doji')
  expect(dataFolderOf({ ...MAC, system: 'windows', home: 'C:\\Users\\ana', env: { APPDATA: 'C:\\Users\\ana\\AppData\\Roaming' } })).toBe(
    'C:\\Users\\ana\\AppData\\Roaming\\doji',
  )
})

test('Should cut every source when offline, and none otherwise', () => {
  const sources = ['yahoo', 'telegram', 'google', 'twelveData', 'alphaVantage', 'finnhub']
  const cut = dojiOptionsFor({ ...MAC, offline: true }, '0.1.0').offline
  const open = dojiOptionsFor(MAC, '0.1.0').offline
  expect(Object.keys(cut)).toEqual(sources)
  expect(Object.values(cut)).toEqual(sources.map(() => true))
  expect(Object.values(open)).toEqual(sources.map(() => false))
})

test("Should sign in with the desktop client of doji's Google project", () => {
  const { google } = dojiOptionsFor(MAC, '0.1.0')
  expect(google.client).toEqual({ id: GOOGLE_CLIENT_ID, secret: GOOGLE_CLIENT_SECRET })
  expect(google.urls).toEqual(googleUrlsFrom({}))
  expect(google.redirectUri).toBeUndefined()
})

test('Should talk to a fake Google only when the launch names one, even offline', () => {
  const fake = dojiOptionsFor({ ...MAC, offline: true, googleApi: 'http://127.0.0.1:5000' }, '0.1.0')
  expect(fake.google.urls).toEqual(googleUrlsFrom({ DOJI_GOOGLE_API: 'http://127.0.0.1:5000' }))
  expect(fake.offline.google).toBe(false)
  expect(fake.offline.yahoo).toBe(true)
  expect(dojiOptionsFor({ ...MAC, offline: true }, '0.1.0').offline.google).toBe(true)
  expect(dojiOptionsFor({ ...MAC, googleApi: 'http://127.0.0.1:5000' }, '0.1.0').offline.google).toBe(false)
})

test('Should ask the sources where they are, and tell its version and its test hooks', () => {
  const options = dojiOptionsFor({ ...MAC, testHooks: true }, '0.3.0')
  expect(options.apis).toEqual(DEFAULT_APIS)
  expect(options.version).toBe('0.3.0')
  expect(options.testHooks).toBe(true)
  expect(dojiOptionsFor(MAC, '0.3.0').testHooks).toBe(false)
})

test('Should answer the interface through the client in the same process', async () => {
  const { client } = opened()
  const state = await client.getState()
  expect(state.watchlists.length).toBeGreaterThan(0)
  const saved = await client.putState({ ...state, symbol: 'KO' })
  expect(saved.kind).toBe('saved')
  expect((await client.getState()).symbol).toBe('KO')
})

test('Should read the settings kept in the data folder', async () => {
  const { client, memory } = opened()
  await memory.ports.files.write('state.json', JSON.stringify(richState()), { flushed: true })
  expect((await client.getState()).watchlists).toHaveLength(richState().watchlists.length)
})

test('Should wait for a save until the settings are written', async () => {
  const { client, work, memory } = opened((ports) => ({
    ...ports,
    files: {
      ...ports.files,
      write: async (name, content, how) => {
        await pause(30)
        await ports.files.write(name, content, how)
      },
    },
  }))
  const state = await client.getState()
  void client.putState({ ...state, symbol: 'KO' })
  expect(memory.names()).not.toContain('state.json')
  await work.settled()
  expect(memory.names()).toContain('state.json')
})

test('Should not wait for a request that only reads', async () => {
  const { client, work } = opened((ports) => ({ ...ports, http: () => new Promise(() => undefined) }))
  void client.getHistory('AAPL').catch(() => undefined)
  await pause(10)
  await expect(Promise.race([work.settled().then(() => 'settled'), pause(500).then(() => 'waited')])).resolves.toBe('settled')
})

test('Should give the interface what only the app has when it is given', () => {
  const desktop: DesktopApi = { startAtLogin: { get: async () => true, set: async (on) => on }, menuTexts: async () => undefined }
  const memory = createMemoryPorts()
  const { client } = openDoji(memory.ports, dojiOptionsFor(MAC, '0.1.0'), createPendingWork(), desktop)
  expect(client.desktop?.startAtLogin).toBe(desktop.startAtLogin)
  expect(opened().client.desktop).toBeUndefined()
})

test('Should hand the alerts to the platform when it watches them', async () => {
  const { watch, box } = createMemoryAlertWatch()
  const memory = createMemoryPorts({ alertWatch: watch })
  const state = richState()
  const line = { id: 'h', kind: 'hline', pane: 'price', timeframe: 'D', value: 60, color: '#FFFFFF', width: 1, pricedAt: '2020-01-01', alert: true }
  await memory.ports.files.write('state.json', JSON.stringify({ ...state, lines: { KO: [line] } }), { flushed: true })
  openDoji(memory.ports, inEnglish(MAC), createPendingWork())
  await pause(20)
  expect(box.plans.at(-1)?.lines.map((planned) => planned.id)).toEqual(['h'])
})

const GOOGLE_LAUNCH: Launch = { ...MAC, googleApi: 'http://google.test' }

const withGoogle = () => {
  let port = 5000
  const closed: string[] = []
  const googleReturn = {
    open: async () => `http://127.0.0.1:${(port += 1)}/oauth/google`,
    close: () => void closed.push('closed'),
  }
  const memory = createMemoryPorts({
    googleReturn,
    answer: (url) => {
      const { pathname } = new URL(url)
      if (pathname === '/token') return answerOf({ access_token: 'access', expires_in: 3600, refresh_token: 'refresh' })
      if (pathname === '/drive/v3/about') return answerOf({ user: { emailAddress: 'ana@example.com' } })
      return answerOf({ files: [] })
    },
  })
  const { client, answerGoogle } = openDoji(memory.ports, inEnglish(GOOGLE_LAUNCH), createPendingWork())
  const stateOfSignIn = async () => {
    const { url } = await client.google.signIn()
    return new URL(url).searchParams.get('state') as string
  }
  return { client, answerGoogle, stateOfSignIn, closed }
}

test('Should answer a return from Google with the page of its result', async () => {
  const { answerGoogle, stateOfSignIn, client } = withGoogle()
  const state = await stateOfSignIn()
  const wrong = await answerGoogle(new URLSearchParams({ code: 'x', state: 'another' }))
  expect(wrong.result).toBe('expired')
  expect(wrong.page).toContain('This sign-in link has expired')
  const denied = await answerGoogle(new URLSearchParams({ error: 'access_denied', state }))
  expect(denied.result).toBe('denied')
  const next = await stateOfSignIn()
  const right = await answerGoogle(new URLSearchParams({ code: 'x', state: next }))
  expect(right.result).toBe('ok')
  expect(right.page).toContain('Signed in to Google Drive')
  expect(right.page).toContain('ana@example.com')
  expect(right.page).toContain('You can close this tab.')
  expect(right.page).not.toContain('href=')
  expect(await client.google.arrival()).toEqual({ email: 'ana@example.com' })
})

test('Should tell the interface of each return it answered', async () => {
  const desktop: DesktopApi = { startAtLogin: { get: async () => true, set: async (on) => on }, menuTexts: async () => undefined }
  const memory = createMemoryPorts()
  const opened = openDoji(memory.ports, dojiOptionsFor(GOOGLE_LAUNCH, '0.1.0'), createPendingWork(), desktop)
  const heard: string[] = []
  const unlisten = opened.client.desktop?.onGoogleReturn?.(() => heard.push('return'))
  await opened.answerGoogle(new URLSearchParams({ code: 'x', state: 'another' }))
  expect(heard).toEqual(['return'])
  unlisten?.()
  await opened.answerGoogle(new URLSearchParams({ code: 'x', state: 'another' }))
  expect(heard).toEqual(['return'])
})

test('Should ask the window for the languages of the system', () => {
  expect(dojiOptionsFor(MAC, '0.1.0').systemLanguages?.()).toEqual(expect.any(Array))
})

test('Should give the AI the same tracked API as the interface', async () => {
  const memory = createMemoryPorts()
  const work = createPendingWork()
  const slow: Ports = {
    ...memory.ports,
    files: {
      ...memory.ports.files,
      write: async (name, content, how) => {
        await pause(30)
        await memory.ports.files.write(name, content, how)
      },
    },
  }
  const { client, askDoji } = openDoji(slow, inEnglish(MAC), work)
  const state = await client.getState()
  void askDoji({ method: 'PUT', path: '/api/state', query: new URLSearchParams(), body: { ...state, symbol: 'KO' } })
  expect(memory.names()).not.toContain('state.json')
  await work.settled()
  expect(memory.names()).toContain('state.json')
})
