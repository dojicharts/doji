import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo, Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import { createServer as createViteServer } from 'vite'
import { afterEach, expect, test, vi } from 'vitest'
import { devRefusal, isPortBusy } from './devGuard'

const ROOT = resolve(import.meta.dirname, '../..')

const listen = (server: Server): Promise<number> =>
  new Promise((done) => server.listen(0, '127.0.0.1', () => done((server.address() as AddressInfo).port)))

const close = (server: Server): Promise<void> => new Promise((done) => server.close(() => done()))

const taken = (...ports: number[]) => vi.fn(async (port: number) => ports.includes(port))

// Runs "npm run dev" in a process group of its own, for as long as it is told at most. When the process that started it
// ends, however it ends, the channel between them closes. Either way the whole group is killed: more than once, because a
// kill can miss a process being started.
const SUPERVISOR = `
  const { spawn } = require('node:child_process')

  if (!process.connected) process.exit(1)
  const dev = spawn('npm', ['run', 'dev'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] })
  let code = 124
  const stop = () => {
    try {
      process.kill(-dev.pid, 'SIGKILL')
    } catch (error) {
      if (error.code === 'ESRCH') process.exit(code)
    }
    setTimeout(stop, 20)
  }
  dev.on('error', (error) => {
    console.error(error.message)
    process.exit(1)
  })
  dev.on('spawn', () => process.send(dev.pid, () => {}))
  dev.on('exit', (exitCode) => {
    code = exitCode ?? code
    stop()
  })
  setTimeout(stop, Number(process.argv[1]))
  process.on('disconnect', () => {
    setTimeout(() => process.exit(code), 5_000)
    stop()
  })
`

// 124, as the timeout command gives, tells a run that was stopped from one that refused to start.
const supervisorArgs = (limit: number) => ['--input-type=commonjs', '-e', SUPERVISOR, String(limit)]

// Out of the group that a Ctrl+C interrupts.
const SUPERVISED = { cwd: ROOT, detached: true }

const runDev = (env: Record<string, string>, limit = 10_000): Promise<{ code: number | null; output: string }> =>
  new Promise((done, reject) => {
    const child = spawn(process.execPath, supervisorArgs(limit), {
      ...SUPERVISED,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    })
    let output = ''
    const collect = (chunk: Buffer) => {
      output += chunk.toString('utf8')
    }
    child.stdout!.on('data', collect)
    child.stderr!.on('data', collect)
    child.on('error', reject)
    child.on('close', (code) => done({ code, output }))
  })

// Stands in for the process that runs the tests. The output goes to the test, which outlives it, so that only the channel
// closes: npm would also end if it could not write.
const INTERRUPTED = `
  import { spawn } from 'node:child_process'

  if (!process.connected) process.exit()
  process.on('disconnect', () => process.exit())
  const child = spawn(process.execPath, ${JSON.stringify(supervisorArgs(10_000))}, {
    ...${JSON.stringify(SUPERVISED)},
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  })
  child.once('message', (group) => process.send([child.pid, -group]))
`

// A negative number is a process group.
const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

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
  const { default: config } = await import('../../vite.config')
  expect(Object.values(config.server?.proxy ?? {})).toEqual(['http://127.0.0.1:4790'])
})

// Vite serves the page's files by their path from packages/ui, so those of packages/ui/api have URLs that begin like the
// ones of doji's API.
test('Should serve the page its own files in development and send doji only the requests of its API', async () => {
  const asked: string[] = []
  const doji = createServer((req, res) => {
    asked.push(req.url!)
    res.end()
  })
  vi.stubEnv('PORT', String(await listen(doji)))
  vi.resetModules()
  const { default: config } = await import('../../vite.config')
  const cacheDir = await mkdtemp(join(tmpdir(), 'doji-vite-'))
  const vite = await createViteServer({
    ...config,
    configFile: false,
    cacheDir,
    logLevel: 'silent',
    // Nothing but serving: no watching, no reloading and no preparing of packages ahead.
    server: { ...config.server, port: 0, watch: null, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  try {
    await vite.listen()
    const page = `http://127.0.0.1:${(vite.httpServer!.address() as AddressInfo).port}`
    const ask = async (path: string): Promise<number> => {
      const answer = await fetch(`${page}${path}`)
      await answer.arrayBuffer()
      return answer.status
    }
    const ui = join(ROOT, 'packages/ui')
    const files = (await readdir(ui, { recursive: true, withFileTypes: true }))
      // What npm installs here, such as a package in a version only this part uses, is not one of the page's files.
      .filter((entry) => entry.isFile() && !relative(ui, entry.parentPath).split(sep).includes('node_modules'))
      // What is in public/ is served from the top.
      .map((entry) => relative(ui, join(entry.parentPath, entry.name)).split(sep).join('/').replace(/^public\//, ''))
    expect(files).toContain('api/client.ts')
    const refused: string[] = []
    // As the page asks for a file, and as it asks again when the file changes.
    for (const path of files.flatMap((file) => [`/${file}`, `/${file}?t=1`])) {
      const status = await ask(path)
      if (status !== 200) refused.push(`${status} ${path}`)
    }
    expect(refused).toEqual([])
    expect(asked).toEqual([])
    const calls = ['/api/state', '/api/logo?symbol=BRK.B', '/api/stream?symbols=BRK.B,%5EGSPC', '/api/alerts/stream', '/api/nothing']
    for (const call of calls) await ask(call)
    expect(asked).toEqual(calls)
  } finally {
    await vite.close()
    doji.closeAllConnections()
    await close(doji)
    await rm(cacheDir, { recursive: true, force: true })
  }
}, 30_000)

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

test('Should leave nothing running when the tests are interrupted while npm run dev starts', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'doji-dev-'))
  const free = createServer()
  const port = await listen(free)
  await close(free)
  const interrupted = spawn(process.execPath, ['--input-type=module', '-e', INTERRUPTED], {
    env: { ...process.env, PORT: String(port), DOJI_DATA_DIR: join(folder, 'data'), DOJI_OFFLINE: '1' },
    detached: true,
    stdio: ['ignore', 'pipe', 'ignore', 'ipc'],
  })
  const firstOutput = once(interrupted.stdout!, 'data')
  let started: number[] = []
  try {
    ;[started] = await once(interrupted, 'message')
    await firstOutput
    expect(started.every(isAlive)).toBe(true)
    process.kill(-interrupted.pid!, 'SIGKILL')
    await vi.waitFor(() => expect(started.filter(isAlive)).toEqual([]), { timeout: 5_000 })
  } finally {
    interrupted.kill('SIGKILL')
    for (const pid of started.filter(isAlive)) process.kill(pid, 'SIGKILL')
    await rm(folder, { recursive: true, force: true })
  }
}, 20_000)

test('Should stop npm run dev when it is still running at its time limit', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'doji-dev-'))
  const free = createServer()
  const port = await listen(free)
  await close(free)
  try {
    const { code } = await runDev({ PORT: String(port), DOJI_DATA_DIR: join(folder, 'data'), DOJI_OFFLINE: '1' }, 100)
    expect(code).toBe(124)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}, 20_000)
