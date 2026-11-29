import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo, Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { devRefusal, isPortBusy } from './devGuard'

const ROOT = resolve(import.meta.dirname, '..')

const listen = (server: Server): Promise<number> =>
  new Promise((done) => server.listen(0, '127.0.0.1', () => done((server.address() as AddressInfo).port)))

const close = (server: Server): Promise<void> => new Promise((done) => server.close(() => done()))

const taken = (...ports: number[]) => vi.fn(async (port: number) => ports.includes(port))

const runDev = (env: Record<string, string>): Promise<{ code: number | null; output: string }> =>
  new Promise((done, reject) => {
    // Its own process group, so a run that does start can be stopped together with the server and Vite.
    const child = spawn('npm', ['run', 'dev'], { cwd: ROOT, env: { ...process.env, ...env }, detached: true })
    let output = ''
    const collect = (chunk: Buffer) => {
      output += chunk.toString('utf8')
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    const timer = setTimeout(() => process.kill(-child.pid!, 'SIGKILL'), 10_000)
    child.on('error', reject)
    child.on('close', (code) => {
      clearTimeout(timer)
      done({ code, output })
    })
  })

afterEach(() => {
  vi.unstubAllEnvs()
})

test('Should refuse to start when the default port is taken', async () => {
  const message = await devRefusal({}, taken(4780))
  expect(message).toContain('Port 4780 is already in use')
  expect(message).toContain('PORT=4790 DOJI_DATA_DIR=/tmp/doji-dev-4790 npm run dev')
})

test('Should refuse another port without its own data folder while the default port is taken', async () => {
  expect(await devRefusal({ PORT: '4790' }, taken(4780))).toContain('Port 4780 is already in use')
})

test('Should start on another port with its own data folder without probing the default port', async () => {
  const portBusy = taken(4780)
  expect(await devRefusal({ PORT: '4790', DOJI_DATA_DIR: '/x' }, portBusy)).toBeNull()
  expect(portBusy.mock.calls).toEqual([[4790]])
})

test('Should refuse to start when the chosen port is taken and suggest another one', async () => {
  const message = await devRefusal({ PORT: '4790', DOJI_DATA_DIR: '/x' }, taken(4790))
  expect(message).toContain('Port 4790 is already in use')
  expect(message).toContain('PORT=4800 DOJI_DATA_DIR=/tmp/doji-dev-4800 npm run dev')
})

test('Should start when no port is taken', async () => {
  expect(await devRefusal({}, taken())).toBeNull()
})

test('Should refuse to start with a short message when the port cannot be checked', async () => {
  const denied = async () => {
    throw new Error('listen EACCES: permission denied 127.0.0.1:80')
  }
  expect(await devRefusal({ PORT: '80' }, denied)).toBe(
    '"npm run dev" did not start, because it could not check the port: listen EACCES: permission denied 127.0.0.1:80',
  )
  expect(await devRefusal({ PORT: 'abc', DOJI_DATA_DIR: '/x' })).toContain('could not check the port: options.port should be')
})

test('Should tell whether a port is taken', async () => {
  const server = createServer()
  const port = await listen(server)
  try {
    expect(await isPortBusy(port)).toBe(true)
  } finally {
    await close(server)
  }
  expect(await isPortBusy(port)).toBe(false)
})

test('Should send the development app to the server on the port in PORT', async () => {
  vi.stubEnv('PORT', '4790')
  vi.resetModules()
  const { default: config } = await import('../vite.config')
  expect(config.server?.proxy).toEqual({ '/api': 'http://127.0.0.1:4790' })
})

test('Should stop npm run dev before it reaches another doji on its port', async () => {
  const requests: string[] = []
  const otherDoji = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`)
    res.end('{}')
  })
  const port = await listen(otherDoji)
  const folder = await mkdtemp(join(tmpdir(), 'doji-dev-'))
  const dataDir = join(folder, 'data')
  try {
    const { code, output } = await runDev({ PORT: String(port), DOJI_DATA_DIR: dataDir, DOJI_OFFLINE: '1' })
    expect(output).toContain(`Port ${port} is already in use`)
    expect(output).not.toContain('VITE')
    expect(code).toBe(1)
    expect(requests).toEqual([])
    expect(existsSync(dataDir)).toBe(false)
  } finally {
    otherDoji.closeAllConnections()
    await close(otherDoji)
    await rm(folder, { recursive: true, force: true })
  }
}, 20_000)
