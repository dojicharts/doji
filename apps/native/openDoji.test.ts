import { expect, test } from 'vitest'
import { DEFAULT_APIS } from '../../packages/core/createDoji'
import { richState } from '../../packages/shared/stateSamples'
import { createMemoryAlertWatch, createMemoryPorts } from '../../packages/core/memoryPorts'
import type { DesktopApi } from '../../packages/ui/api/client'
import type { Ports } from '../../packages/core/ports'
import { type Launch, dataFolderOf, dojiOptionsFor, openDoji } from './openDoji'
import { createPendingWork } from './pendingWork'

const MAC: Launch = { system: 'macos', home: '/Users/ana', env: {}, dataDir: null, offline: false, testHooks: false }

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

const opened = (change: (ports: Ports) => Ports = (ports) => ports, launch: Launch = MAC) => {
  const memory = createMemoryPorts()
  const work = createPendingWork()
  const { client } = openDoji(change(memory.ports), dojiOptionsFor(launch, '0.1.0'), work)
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

test('Should leave Google out of the app for now', () => {
  expect(dojiOptionsFor(MAC, '0.1.0').google.client).toBeNull()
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
  const desktop: DesktopApi = { startAtLogin: { get: async () => true, set: async (on) => on } }
  const memory = createMemoryPorts()
  const { client } = openDoji(memory.ports, dojiOptionsFor(MAC, '0.1.0'), createPendingWork(), desktop)
  expect(client.desktop).toBe(desktop)
  expect(opened().client.desktop).toBeUndefined()
})

test('Should hand the alerts to the platform when it watches them', async () => {
  const { watch, box } = createMemoryAlertWatch()
  const memory = createMemoryPorts({ alertWatch: watch })
  const state = richState()
  const line = { id: 'h', kind: 'hline', pane: 'price', timeframe: 'D', value: 60, color: '#FFFFFF', width: 1, pricedAt: '2020-01-01', alert: true }
  await memory.ports.files.write('state.json', JSON.stringify({ ...state, lines: { KO: [line] } }), { flushed: true })
  openDoji(memory.ports, dojiOptionsFor(MAC, '0.1.0'), createPendingWork())
  await pause(20)
  expect(box.plans.at(-1)?.lines.map((planned) => planned.id)).toEqual(['h'])
})
