import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { type Server, type ServerResponse, createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { request as httpRequest } from 'node:http'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { GOOGLE_CLIENT_ID, GOOGLE_SCOPE } from '../packages/core/googleClient'
import chartFixture from '../packages/core/provider/__fixtures__/chart-aapl-split.json'
import { parseHistory } from '../packages/core/provider/yahoo'
import { normalizeState } from '../packages/shared/normalizeState'
import { richState } from '../packages/shared/stateSamples'
import type { AlertEvent, AppState } from '../packages/shared/types'

const START_LIMIT_MS = 60_000
const CLOSE_LIMIT_MS = 4000
const KILL_AFTER_MS = 5000
const STILL_ALIVE_MS = 2000
const FIRE_LIMIT_MS = 10_000
const RECORD_LIMIT_MS = 15_000
const SHOWN_RECORD_LIMIT_MS = 60_000
const MINUTE_MS = 60_000
const MINUTE_LATE_MS = 20_000
const POLL_MS = 250
const GOOGLE_RETURN_LIMIT_MS = 20_000
const GOOGLE_STOP_LIMIT_MS = 3000
const GOOGLE_SYNC_LIMIT_MS = 20_000
const SAVE_LIMIT_MS = 10_000
const AI_LIMIT_MS = 30_000
const AI_LISTS = ['get_watchlists', 'create_watchlist', 'add_to_watchlist', 'scan_watchlist', 'get_chart']
const AI_LIST = 'Desde la IA'
const FAKE_EMAIL = 'ana@example.com'
const NEWER_VERSION = '99.0.0'
const NEWER_FILE = `/doji-${NEWER_VERSION}.bin`
const NEWER_PAYLOAD = 'not doji'
const THROWAWAY_KEY_SIGNATURE =
  'dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSNjlwSVU5UWwwR0lNUy9MblpoMU4vL294S2padkFiOWVDQWVCemJpaUZqRkhKUGxseW1oNGNrNlNUdVJ4ak8yOFBHNzdBTjJZZmRnZXFGV3d3VmhVY3M1MkpoOWRsb1FzPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk2Mzg0MzEyCWZpbGU6cGF5bG9hZApqVnlNRlFBbkRadmsxT3NKVE1TWnFIb0I5SWVnOGQxV3hzWFJBMU8xYkhzbW9uYUdUOFp0YnpVK0gvNUZHcDBZK2hTU1RKVlYra20yczdnWFZUbkFBQT09Cg=='
const PNG_SIGNATURE = '89504e470d0a1a0a'

const SYMBOL = 'BTC-USD'
const LEVEL = 10_000_000
const BELOW = 9_999_990
const ABOVE = 10_000_010
const NOTE = 'prueba'
const CHAT = 42
const TOKEN = `123456:${'a'.repeat(35)}`
const EXPECTED_TELEGRAM = `🔔 ${SYMBOL} crossed ${LEVEL}.00 going up, now at ${ABOVE}.00 · ${NOTE}`

const release = resolve(import.meta.dirname, '../apps/native/src-tauri/target/release')

const appPath = (): string => {
  if (process.env.DOJI_NATIVE_APP) return process.env.DOJI_NATIVE_APP
  if (process.platform === 'darwin') return join(release, 'bundle/macos/doji.app/Contents/MacOS/doji')
  return join(release, process.platform === 'win32' ? 'doji.exe' : 'doji')
}

const hiddenMinutes = (): number => {
  const given = process.argv.find((argument) => argument.startsWith('--hidden-minutes='))
  if (given === undefined) return 0
  const minutes = Number(given.slice('--hidden-minutes='.length))
  if (!Number.isInteger(minutes) || minutes < 1) {
    console.error('--hidden-minutes pide un número entero de minutos, por ejemplo --hidden-minutes=16')
    process.exit(1)
  }
  return minutes
}

const app = appPath()
if (!existsSync(app)) {
  console.error('Build it first: npm run native:build')
  process.exit(1)
}

const minutes = hiddenMinutes()
const long = minutes > 0

const testState = (): AppState =>
  normalizeState({
    ...richState(),
    symbol: 'AAPL',
    language: 'en',
    indicatorAlerts: {},
    lines: { [SYMBOL]: [{ kind: 'hline', id: 'watched', pane: 'price', value: LEVEL, alert: true, text: NOTE }] },
  })

const expected = richState().watchlists.length
const dir = await mkdtemp(join(tmpdir(), 'doji-native-smoke-'))
await writeFile(join(dir, 'state.json'), JSON.stringify(testState()))
const savedAt = new Date().toISOString()
await mkdir(join(dir, 'cache'))
await writeFile(join(dir, 'cache', 'AAPL.json'), JSON.stringify({ ...parseHistory(chartFixture, savedAt), fullAt: savedAt }))
const saveDir = await mkdtemp(join(tmpdir(), 'doji-native-saved-'))
if (long) await writeFile(join(dir, 'telegram.json'), JSON.stringify({ token: TOKEN, bot: 'doji_test_bot', chatId: CHAT }))

const env: Record<string, string> = { ...process.env, DOJI_DATA_DIR: dir, DOJI_TEST_HOOKS: '1', DOJI_SAVE_DIR: saveDir } as Record<string, string>

const output: string[] = []
const errors: string[] = []
const heard = new Set<() => void>()
let child: ChildProcess | null = null
const servers: Server[] = []
const sent: { path: string; body: string }[] = []
const updatesAsked: string[] = []
// What outlives the steps that open it, for the end of the run to close.
const held: { ai: Client | null; reopened: number | null } = { ai: null, reopened: null }
const ended: { exit: { code: number | null; signal: NodeJS.Signals | null } | null } = { exit: null }

function fail(message: string): never {
  throw new Error(message)
}

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

const waitFor = (found: (line: string) => boolean, what: string, limitMs: number, from = 0): Promise<string> =>
  new Promise((done, reject) => {
    const look = (): void => {
      const unreadable = output.find((line) => line.startsWith('doji ready: settings unreadable'))
      const line = output.slice(from).find(found)
      if (line !== undefined) finish(() => done(line))
      else if (unreadable !== undefined) finish(() => reject(new Error(`la app no pudo leer los ajustes: ${unreadable}`)))
      else if (ended.exit !== null) finish(() => reject(new Error(`la app se cerró antes de ${what} (código ${ended.exit?.code}, señal ${ended.exit?.signal})`)))
    }
    const timer = setTimeout(() => finish(() => reject(new Error(`no llegó ${what} en ${limitMs / 1000} s`))), limitMs)
    const finish = (settle: () => void): void => {
      clearTimeout(timer)
      heard.delete(look)
      settle()
    }
    heard.add(look)
    look()
  })

const order = (text: string): void => {
  child?.stdin?.write(`${text}\n`)
}

const stopChild = async (): Promise<void> => {
  const running = child
  if (!running || ended.exit !== null) return
  running.kill('SIGTERM')
  const forced = setTimeout(() => running.kill('SIGKILL'), KILL_AFTER_MS)
  await new Promise<void>((done) => running.once('exit', () => done()))
  clearTimeout(forced)
}

const savedState = async (): Promise<AppState & { alertHistory: AlertEvent[] }> =>
  JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as AppState & { alertHistory: AlertEvent[] }

const recordedIn = async (limitMs: number): Promise<number | null> => {
  const started = Date.now()
  while (Date.now() - started < limitMs) {
    const state = await savedState().catch(() => null)
    const event = state?.alertHistory.find((item) => item.symbol === SYMBOL && item.level === LEVEL)
    const line = state?.lines[SYMBOL]?.find((item) => item.id === 'watched')
    if (event && line && !('alert' in line)) return Date.now() - started
    await sleep(POLL_MS)
  }
  return null
}

const startTelegram = (): Promise<string> =>
  new Promise((done) => {
    const server = createServer((request, response) => {
      const parts: Buffer[] = []
      request.on('data', (part: Buffer) => parts.push(part))
      request.on('end', () => {
        sent.push({ path: request.url ?? '', body: Buffer.concat(parts).toString('utf8') })
        response.setHeader('Content-Type', 'application/json')
        response.end(JSON.stringify({ ok: true, result: {} }))
      })
    })
    servers.push(server)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      done(`http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`)
    })
  })

const drive: { text: string | null } = { text: null }

const driveFile = () => ({
  id: 'file',
  md5Checksum: createHash('md5').update(drive.text ?? '').digest('hex'),
  modifiedTime: new Date().toISOString(),
  trashed: false,
})

const answerAsGoogle = (asked: URL, method: string, body: string, response: ServerResponse): void => {
  const { pathname, searchParams } = asked
  const reply = (answer: unknown, status = 200): void => {
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(answer))
  }
  if (pathname === '/o/oauth2/v2/auth') {
    const back = new URL(searchParams.get('redirect_uri') ?? '')
    back.search = new URLSearchParams({ code: 'smoke', state: searchParams.get('state') ?? '' }).toString()
    response.writeHead(302, { Location: back.href })
    response.end()
    return
  }
  if (pathname === '/token') return reply({ access_token: 'access', expires_in: 3600, refresh_token: 'refresh' })
  if (pathname === '/revoke') return reply({})
  if (pathname === '/drive/v3/about') return reply({ user: { emailAddress: FAKE_EMAIL } })
  if (pathname.startsWith('/upload/drive/v3/files') && searchParams.get('uploadType') === 'multipart') {
    drive.text = body.split('\r\n').at(-3) ?? null
    return reply(driveFile())
  }
  if (pathname === '/drive/v3/files') {
    if (method === 'POST') return reply({ id: 'folder' })
    if (searchParams.get('q')?.includes('google-apps.folder')) return reply({ files: [{ id: 'folder' }] })
    return reply({ files: drive.text === null ? [] : [driveFile()] })
  }
  if (pathname !== '/drive/v3/files/file' || drive.text === null) return reply({}, 404)
  if (searchParams.get('alt') !== 'media') return reply(driveFile())
  response.writeHead(200, { 'Content-Type': 'application/json' })
  response.end(drive.text)
}

const startGoogle = (): Promise<string> =>
  new Promise((done) => {
    const server = createServer((request, response) => {
      const parts: Buffer[] = []
      request.on('data', (part: Buffer) => parts.push(part))
      request.on('end', () =>
        answerAsGoogle(new URL(request.url ?? '/', 'http://127.0.0.1'), request.method ?? 'GET', Buffer.concat(parts).toString('utf8'), response),
      )
    })
    servers.push(server)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      done(`http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`)
    })
  })

const startUpdates = (): Promise<string> =>
  new Promise((done) => {
    const server = createServer((request, response) => {
      const path = request.url ?? '/'
      updatesAsked.push(path)
      const address = server.address()
      const home = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
      if (path === '/latest.json') {
        const platform = { url: `${home}${NEWER_FILE}`, signature: THROWAWAY_KEY_SIGNATURE }
        const platforms = Object.fromEntries(['darwin-aarch64', 'darwin-x86_64', 'windows-x86_64', 'linux-x86_64'].map((key) => [key, platform]))
        response.setHeader('Content-Type', 'application/json')
        response.end(JSON.stringify({ version: NEWER_VERSION, pub_date: new Date().toISOString(), platforms }))
      } else if (path === NEWER_FILE) {
        response.end(NEWER_PAYLOAD)
      } else {
        response.writeHead(404)
        response.end()
      }
    })
    servers.push(server)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      done(`http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`)
    })
  })

const run = promisify(execFile)

const commandOf = async (pid: number): Promise<string> => {
  try {
    if (process.platform === 'win32') return (await run('tasklist', ['/FI', `PID eq ${pid}`])).stdout
    return (await run('ps', ['-o', 'command=', '-p', String(pid)])).stdout.trim()
  } catch {
    return ''
  }
}

// An AppImage runs its own program from where it is mounted, so its command line never names the AppImage: on Linux the
// app is told by the data folder of this run, which it inherited from the bridge.
const isApp = async (pid: number): Promise<boolean> => {
  if (process.platform === 'linux') {
    const environment = await readFile(`/proc/${pid}/environ`, 'utf8').catch(() => '')
    return environment.split('\0').includes(`DOJI_DATA_DIR=${dir}`)
  }
  const command = await commandOf(pid)
  return process.platform === 'win32' ? command.toLowerCase().includes('doji.exe') : command.includes(app)
}

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

type DoorFile = { port: number; token: string; pid: number }

const doorFile = async (): Promise<DoorFile> => JSON.parse(await readFile(join(dir, 'mcp.json'), 'utf8')) as DoorFile

const askDoor = (port: number, headers: Record<string, string>): Promise<number> =>
  new Promise((done, reject) => {
    const request = httpRequest(
      { host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Doji-Session': 'smoke', ...headers } },
      (response) => {
        response.resume()
        done(response.statusCode ?? 0)
      },
    )
    request.on('error', reject)
    request.end('{}')
  })

const checkDoor = async (): Promise<void> => {
  const line = await waitFor((item) => /^mcp: listening on 127\.0\.0\.1:\d+$/.test(item), 'que la app abriera la puerta de las apps de IA en 127.0.0.1', START_LIMIT_MS)
  const port = Number(line.slice(line.lastIndexOf(':') + 1))
  const file = await doorFile()
  if (file.port !== port) fail(`mcp.json dice el puerto ${file.port} y la app escucha en ${port}`)
  if (typeof file.token !== 'string' || file.token.length < 32) fail('mcp.json no guarda un token largo')
  if (file.pid !== child?.pid) fail(`mcp.json dice el proceso ${file.pid} y la app es el ${child?.pid}`)
  if (process.platform !== 'win32' && ((await stat(join(dir, 'mcp.json'))).mode & 0o777) !== 0o600) fail('mcp.json no es solo del dueño (0600)')
  const without = await askDoor(port, {})
  if (without !== 401) fail(`la puerta sin token dio ${without} y debía dar 401`)
  const browser = await askDoor(port, { Authorization: `Bearer ${file.token}`, Origin: 'https://example.com' })
  if (browser !== 403) fail(`la puerta con un Origin dio ${browser} y debía dar 403`)
  console.log(`la app abre la puerta de las apps de IA solo en 127.0.0.1:${port}, con un token en mcp.json que solo lee su dueño, y rechaza lo que no lleva el token o viene de un navegador`)
}

const connectAi = async (): Promise<Client> => {
  const transport = new StdioClientTransport({ command: app, args: ['--mcp'], env: { ...env, DOJI_DATA_DIR: dir }, stderr: 'pipe' })
  transport.stderr?.on('data', (part: Buffer) => errors.push(...part.toString('utf8').split('\n').filter((line) => line !== '')))
  const client = new Client({ name: 'native-smoke', version: '1' })
  await client.connect(transport)
  return client
}

const aiCall = async (client: Client, name: string, args: Record<string, unknown> = {}): Promise<{ isError: boolean; text: string }> => {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: AI_LIMIT_MS })
  const content = result.content as { type: string; text?: string }[]
  return { isError: result.isError === true, text: content[0]?.text ?? '' }
}

const listsFrom = (text: string): string[] => (JSON.parse(text) as { watchlists: { name: string }[] }).watchlists.map((list) => list.name)

const keptWithin = async (found: () => Promise<boolean>, limitMs: number): Promise<number | null> => {
  const started = Date.now()
  while (Date.now() - started < limitMs) {
    if (await found().catch(() => false)) return Date.now() - started
    await sleep(POLL_MS)
  }
  return null
}

const talkToAi = async (): Promise<void> => {
  const client = await connectAi()
  held.ai = client
  const names = (await client.listTools()).tools.map((tool) => tool.name)
  for (const name of AI_LISTS) if (!names.includes(name)) fail(`el puente no ofrece la herramienta ${name} (ofrece ${names.join(', ')})`)
  console.log(`doji --mcp es un servidor MCP por stdio con las mismas herramientas que el doji del repositorio (${names.length}, entre ellas ${AI_LISTS.join(', ')})`)

  const lists = await aiCall(client, 'get_watchlists')
  if (lists.isError || listsFrom(lists.text).length !== expected) fail(`get_watchlists dio ${lists.text} y debía dar ${expected} listas`)
  console.log(`la IA lee las listas de la app (${expected})`)

  const mark = output.length
  const created = await aiCall(client, 'create_watchlist', { name: AI_LIST, symbols: ['AAPL'] })
  if (created.isError) fail(`create_watchlist falló: ${created.text}`)
  const onDisk = await keptWithin(async () => (await readFile(join(dir, 'state.json'), 'utf8')).includes(AI_LIST), SAVE_LIMIT_MS)
  if (onDisk === null) fail(`state.json no tiene la lista de la IA en ${SAVE_LIMIT_MS / 1000} s`)
  console.log(`la lista que crea la IA se guarda en state.json a los ${onDisk} ms`)
  const onDrive = await keptWithin(async () => drive.text?.includes(AI_LIST) === true, GOOGLE_SYNC_LIMIT_MS)
  if (onDrive === null) fail(`el Drive de prueba no recibió la lista de la IA en ${GOOGLE_SYNC_LIMIT_MS / 1000} s`)
  console.log(`la lista de la IA llega a Drive como cualquier otro cambio, a los ${onDrive} ms`)

  const chart = await aiCall(client, 'get_chart', { symbol: 'AAPL' })
  if (chart.isError) fail(`get_chart de AAPL falló: ${chart.text}`)
  console.log('la IA lee el gráfico de AAPL con los datos de la caché')

  const line = await aiCall(client, 'add_horizontal_line', { symbol: 'AAPL', price: 100, alert: true })
  if (line.isError) fail(`add_horizontal_line falló: ${line.text}`)
  await waitFor((item) => item === 'alerts: watching 2 alerts on 2 symbols', 'que el plan de alertas incluyera la línea que puso la IA', SAVE_LIMIT_MS, mark)
  console.log('la alerta que pone la IA llega a Rust: la app vigila dos alertas en dos símbolos')
}

const talkToAiHidden = async (): Promise<void> => {
  const client = held.ai ?? fail('no hay cliente de IA')
  const started = Date.now()
  const lists = await aiCall(client, 'get_watchlists')
  if (lists.isError || listsFrom(lists.text).length !== expected + 1) fail(`con la ventana oculta get_watchlists dio ${lists.text}`)
  console.log(`con la ventana oculta la IA sigue recibiendo respuesta, en ${Date.now() - started} ms`)
}

const talkToAiAfterHiding = async (): Promise<void> => {
  const client = held.ai ?? fail('no hay cliente de IA')
  const lists = await aiCall(client, 'get_watchlists').catch((error: unknown) => ({ isError: true, text: error instanceof Error ? error.message : String(error) }))
  if (!lists.isError) {
    console.log(`tras ${minutes} minutos con la ventana oculta la página contestó a la IA`)
    return
  }
  if (!lists.text.includes('asleep')) fail(`tras ${minutes} minutos con la ventana oculta la IA recibió: ${lists.text}`)
  console.log('con la ventana oculta la página no contestó a la IA (dormida)')
  const shown = output.length
  order('show')
  await waitFor((line) => line === 'doji shown', 'que la ventana se mostrara', CLOSE_LIMIT_MS, shown)
  const again = await aiCall(client, 'get_watchlists')
  if (again.isError) fail(`con la ventana abierta la IA siguió sin respuesta: ${again.text}`)
  console.log('al abrir la ventana la IA vuelve a recibir respuesta')
}

// The app that another program started is closed by its process, as its output is not read.
const closeReopened = async (pid: number, which: string): Promise<void> => {
  process.kill(pid)
  const started = Date.now()
  while (isAlive(pid) && Date.now() - started < CLOSE_LIMIT_MS * 2) await sleep(POLL_MS)
  if (isAlive(pid)) fail(`${which} (${pid}) no terminó`)
  held.reopened = null
}

const openedByAi = async (): Promise<void> => {
  const client = await connectAi()
  held.ai = client
  const lists = await aiCall(client, 'get_watchlists')
  if (lists.isError || listsFrom(lists.text).length !== expected + 1) fail(`con la app cerrada, get_watchlists dio ${lists.text} y debía dar ${expected + 1} listas`)
  const file = await doorFile()
  held.reopened = file.pid
  if (!(await isApp(file.pid))) fail(`el proceso ${file.pid} de mcp.json no es la app (${await commandOf(file.pid)})`)
  console.log('con la app cerrada, el puente la abre oculta y la IA recibe sus listas, con la que creó antes incluida')
  await client.close()
  held.ai = null
  await closeReopened(file.pid, 'la app que abrió el puente')
  console.log('la app que abrió el puente se cierra sin dejar nada en marcha')
}

const startApp = (args: string[] = []): ChildProcess => {
  ended.exit = null
  const started = spawn(app, args, { env, stdio: ['pipe', 'pipe', 'pipe'] })
  child = started
  createInterface({ input: started.stderr as NodeJS.ReadableStream }).on('line', (line) => errors.push(line))
  createInterface({ input: started.stdout as NodeJS.ReadableStream }).on('line', (line) => {
    output.push(line)
    for (const look of [...heard]) look()
  })
  started.on('exit', (code, signal) => {
    ended.exit = { code, signal }
    for (const look of [...heard]) look()
  })
  return started
}

// The new version is pretended: nothing is downloaded or installed, and the app restarts into itself.
const restartForNewVersion = async (lists: number): Promise<void> => {
  const mark = output.length
  // As one opened when the computer starts: the copy that the restart opens has to come with its window.
  const running = startApp(['--hidden'])
  await waitFor((line) => line === `doji ready: settings with ${lists} lists`, 'que la app volviera a abrirse', START_LIMIT_MS, mark)
  order(`update ${NEWER_VERSION}`)
  // Only on Mac is it known that the system takes a click made by the page as one that may open a link.
  if (process.platform === 'darwin') {
    order("click What's new")
    const notes = `opened outside: https://github.com/dojicharts/doji/releases/tag/v${NEWER_VERSION}`
    await waitFor((line) => line === notes, `que «What's new» abriera las notas de la ${NEWER_VERSION}`, CLOSE_LIMIT_MS, mark)
    console.log(`«What's new» abre en el navegador del sistema las notas de la ${NEWER_VERSION}`)
  }
  order('click Restart')
  await waitFor((line) => line === `updates: restarting into ${NEWER_VERSION}`, 'que «Restart» pidiera el reinicio', CLOSE_LIMIT_MS, mark)
  await waitFor((line) => line === 'doji closed after saving', 'que la app guardara antes de reiniciar', CLOSE_LIMIT_MS, mark)
  const gone = await keptWithin(async () => ended.exit !== null, CLOSE_LIMIT_MS)
  if (gone === null) fail(`la app no salió para reiniciar en ${CLOSE_LIMIT_MS / 1000} s`)
  if (ended.exit?.code !== 0) fail(`la app salió para reiniciar con el código ${ended.exit?.code} y la señal ${ended.exit?.signal}`)
  const back = await keptWithin(async () => {
    const { pid } = await doorFile()
    if (pid === running.pid || !(await isApp(pid))) return false
    held.reopened = pid
    return true
  }, START_LIMIT_MS)
  if (back === null || held.reopened === null) fail(`la app no volvió a abrirse tras «Restart» en ${START_LIMIT_MS / 1000} s`)
  // Windows' tasklist does not give the arguments of a process.
  if (process.platform !== 'win32') {
    const command = await commandOf(held.reopened)
    if (command.includes('--hidden')) fail(`la app reabierta conserva --hidden y saldría sin ventana (${command})`)
    console.log('la copia reabierta ya no lleva --hidden, aunque la anterior arrancó con él')
  }
  if ((await savedState()).watchlists?.length !== lists) fail('los ajustes no siguen enteros tras reiniciar')
  console.log(`«Restart» guarda lo pendiente, sale y vuelve a abrir la app, con los ajustes enteros, en ${back} ms`)
  await closeReopened(held.reopened, 'la app reabierta')
}

const fileHash = async (): Promise<string> => createHash('sha256').update(await readFile(app)).digest('hex')

const rejectForeignUpdate = async (before: string): Promise<void> => {
  const rejected = await waitFor((line) => line.startsWith(`updates: ${NEWER_VERSION} rejected: `), `que la app rechazara la ${NEWER_VERSION}`, START_LIMIT_MS)
  for (const path of ['/latest.json', NEWER_FILE]) {
    if (!updatesAsked.includes(path)) fail(`la app no pidió ${path} al servidor de actualizaciones de prueba`)
  }
  if (output.some((line) => line.startsWith(`updates: ${NEWER_VERSION} installed`) || line.startsWith(`updates: ${NEWER_VERSION} ready`))) {
    fail(`la app aceptó la ${NEWER_VERSION}, que no firmó doji`)
  }
  if (ended.exit !== null) fail('la app se cerró al rechazar la actualización')
  if ((await fileHash()) !== before) fail('el archivo de la app cambió al rechazar la actualización')
  console.log(`la app pregunta al servidor de actualizaciones de prueba, descarga la ${NEWER_VERSION} y la rechaza porque no la firmó doji (${rejected.slice(`updates: ${NEWER_VERSION} rejected: `.length)})`)
}

const telegramGot = async (limitMs: number): Promise<{ path: string; body: string } | undefined> => {
  const started = Date.now()
  while (Date.now() - started < limitMs) {
    const found = sent.find((item) => item.path.endsWith('/sendMessage'))
    if (found) return found
    await sleep(POLL_MS)
  }
  return undefined
}

const reportOf = (line: string): { prices: number; stream: string } | null => {
  const match = /^alerts: (\d+) prices in the last minute, stream (open|closed)$/.exec(line)
  return match ? { prices: Number(match[1]), stream: match[2] } : null
}

const accepts = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const socket = connect({ host: '127.0.0.1', port })
    socket.once('connect', () => {
      socket.destroy()
      done(true)
    })
    socket.once('error', () => done(false))
  })

const stopsAccepting = async (port: number, limitMs: number): Promise<boolean> => {
  const started = Date.now()
  while (Date.now() - started < limitMs) {
    if (!(await accepts(port))) return true
    await sleep(POLL_MS / 5)
  }
  return false
}

const withoutRedirect = (url: string | URL): Promise<Response> => fetch(url, { redirect: 'manual' })

const signInWithGoogle = async (googleApi: string): Promise<void> => {
  const mark = output.length
  order('google')
  const opened = await waitFor((line) => line.startsWith('opened outside: '), 'que la app abriera Google en el navegador', GOOGLE_RETURN_LIMIT_MS, mark)
  const url = new URL(opened.slice('opened outside: '.length))
  if (`${url.origin}${url.pathname}` !== `${googleApi}/o/oauth2/v2/auth`) fail(`la app abrió ${url.origin}${url.pathname} y no la página de Google de prueba`)
  const back = new URL(url.searchParams.get('redirect_uri') ?? 'about:blank')
  const port = Number(back.port)
  if (back.hostname !== '127.0.0.1' || back.pathname !== '/oauth/google' || !(port > 0)) fail(`la vuelta de Google es ${back.href} y debía ser http://127.0.0.1:<puerto>/oauth/google`)
  if (url.searchParams.get('client_id') !== GOOGLE_CLIENT_ID) fail('la app no pidió entrar con el cliente de escritorio de doji')
  if (url.searchParams.get('scope') !== GOOGLE_SCOPE) fail(`la app pidió el permiso ${url.searchParams.get('scope')}`)
  if (!output.slice(mark).includes(`google: listening on 127.0.0.1:${port}`)) fail('la app no dijo que escuchaba en 127.0.0.1 en el puerto de la vuelta')
  console.log(`«Sign in with Google» abre la página de Google en el navegador del sistema, con la vuelta en 127.0.0.1:${port} y solo el permiso de los archivos de doji`)

  const home = `http://127.0.0.1:${port}`
  const wrong = await withoutRedirect(`${home}/oauth/google?code=x&state=otro`)
  if (wrong.status !== 303 || wrong.headers.get('location') !== '/oauth/google/done?result=expired') fail(`una vuelta con otro state dio ${wrong.status} hacia ${wrong.headers.get('location')}`)
  const expired = await fetch(new URL(wrong.headers.get('location') ?? '/', home))
  if (expired.status !== 200 || !(await expired.text()).includes('This sign-in link has expired')) fail('la vuelta con otro state no enseñó la tarjeta de enlace caducado')
  if (!(await accepts(port))) fail('la app dejó de escuchar tras una vuelta con otro state')
  console.log('una vuelta con otro state recibe «This sign-in link has expired» y la app sigue escuchando')

  const shown = output.length
  const toGoogle = await withoutRedirect(url)
  const returnTo = toGoogle.headers.get('location')
  if (toGoogle.status !== 302 || !returnTo) fail(`el Google de prueba contestó ${toGoogle.status}`)
  const returned = await withoutRedirect(returnTo)
  const done = returned.headers.get('location')
  if (returned.status !== 303 || done !== '/oauth/google/done?result=ok') fail(`la vuelta buena dio ${returned.status} hacia ${done}`)
  if (done.includes('code=') || done.includes('state=')) fail('el código de Google se quedó en la dirección')
  const card = await fetch(new URL(done, home))
  const page = await card.text()
  if (card.status !== 200) fail(`la tarjeta del resultado dio ${card.status}`)
  for (const text of ['Signed in to Google Drive', FAKE_EMAIL, 'You can close this tab.']) {
    if (!page.includes(text)) fail(`la tarjeta del resultado no dice «${text}»`)
  }
  if (page.includes('href=')) fail('la tarjeta del resultado tiene un enlace')
  console.log(`la vuelta buena redirige sin el código y la tarjeta dice «Signed in to Google Drive», ${FAKE_EMAIL} y «You can close this tab.»`)

  await waitFor((line) => line === 'doji shown', 'que la app se pusiera delante al volver de Google', CLOSE_LIMIT_MS, shown)
  console.log('al volver de Google la app enseña su ventana y la pone delante')
  if (!(await stopsAccepting(port, GOOGLE_STOP_LIMIT_MS))) fail(`la app sigue escuchando en el puerto ${port} tras servir el resultado`)
  console.log('tras servir el resultado la app deja de escuchar')

  const account = JSON.parse(await readFile(join(dir, 'google.json'), 'utf8')) as { email?: string; refreshToken?: string }
  if (account.email !== FAKE_EMAIL || typeof account.refreshToken !== 'string') fail('google.json no guarda la cuenta y el permiso')
  if (process.platform !== 'win32' && ((await stat(join(dir, 'google.json'))).mode & 0o777) !== 0o600) fail('google.json no es solo del dueño (0600)')
  console.log('la sesión queda en google.json de la carpeta de datos, solo para su dueño')

  const started = Date.now()
  while (Date.now() - started < GOOGLE_SYNC_LIMIT_MS) {
    const uploaded = drive.text === null ? null : (JSON.parse(drive.text) as { watchlists?: unknown[] })
    if (uploaded?.watchlists?.length === expected) {
      console.log(`tras entrar, la app sube los ajustes a Drive como la web (listas de seguimiento: ${expected})`)
      return
    }
    await sleep(POLL_MS)
  }
  fail(`el Drive de prueba no recibió los ajustes en ${GOOGLE_SYNC_LIMIT_MS / 1000} s`)
}

const saved = async (buttons: string[]): Promise<{ name: string; bytes: Buffer }> => {
  const mark = output.length
  for (const label of buttons) {
    order(`click ${label}`)
    await sleep(300)
  }
  const line = await waitFor((item) => item.startsWith('saved: ') || item.startsWith('save failed: '), 'que la app guardara el archivo', SAVE_LIMIT_MS, mark)
  const match = /^saved: (.+) \((\d+) bytes\)$/.exec(line)
  if (!match) fail(`la app no guardó el archivo: ${line}`)
  const [, name, size] = match
  const bytes = await readFile(join(saveDir, name))
  if (bytes.length !== Number(size)) fail(`el archivo ${name} tiene ${bytes.length} bytes y la app dijo ${size}`)
  return { name, bytes }
}

const saveExports = async (): Promise<void> => {
  const config = await saved(['Settings', 'Configuration', 'Export settings'])
  if (!/^doji-config-\d{4}-\d{2}-\d{2}\.json$/.test(config.name)) fail(`nombre de los ajustes inesperado: ${config.name}`)
  const lists = (JSON.parse(config.bytes.toString('utf8')) as { watchlists?: unknown[] }).watchlists?.length
  if (lists !== expected) fail(`los ajustes guardados tienen ${lists} listas y debían tener ${expected}`)
  console.log(`la app guarda los ajustes exportados enteros (${config.bytes.length} bytes)`)

  const csv = await saved(['Close settings', 'Watchlists', 'Export as CSV'])
  if (!csv.name.endsWith('.csv')) fail(`nombre del CSV inesperado: ${csv.name}`)
  const header = csv.bytes.toString('utf8').split('\n')[0]
  if (header !== 'Symbol,Name,Exchange,Section') fail(`la primera línea del CSV es «${header}»`)
  console.log(`la app guarda la lista exportada a CSV entera (${csv.bytes.length} bytes)`)

  const image = await saved(['Save image'])
  if (!/^doji-AAPL-1D-\d{4}-\d{2}-\d{2}\.png$/.test(image.name)) fail(`nombre de la imagen inesperado: ${image.name}`)
  if (image.bytes.subarray(0, 8).toString('hex') !== PNG_SIGNATURE || image.bytes.length <= 1000) fail(`la imagen guardada no es un PNG entero (${image.bytes.length} bytes)`)
  console.log(`la app guarda la imagen del gráfico entera (${image.bytes.length} bytes)`)
}

const hide = async (): Promise<void> => {
  const mark = output.length
  order('close')
  await waitFor((line) => line === 'doji hidden: still watching alerts', 'que cerrar la ventana la ocultara', CLOSE_LIMIT_MS, mark)
  await sleep(STILL_ALIVE_MS)
  if (ended.exit !== null) fail('la app salió al cerrar la ventana en vez de quedarse vigilando')
  console.log('al cerrar la ventana la app sigue en marcha, oculta, y vigilando las alertas')
}

const hiddenWatch = async (): Promise<string[]> => {
  const table: string[] = []
  let from = output.length
  for (let minute = 1; minute <= minutes; minute += 1) {
    const line = await waitFor((item) => reportOf(item) !== null, `el aviso del minuto ${minute} de las alertas`, MINUTE_MS + MINUTE_LATE_MS, from)
    from = output.indexOf(line, from) + 1
    const report = reportOf(line)
    if (!report || report.prices === 0) {
      fail(`el minuto ${minute} con la ventana oculta no oyó ningún precio de Yahoo (${line}); si Yahoo rechaza la conexión, no hay prueba posible`)
    }
    table.push(`minuto ${String(minute).padStart(2, ' ')}: ${report.prices} precios, canal ${report.stream}`)
    console.log(`ventana oculta, ${table.at(-1)}`)
  }
  return table
}

try {
  const googleApi = await startGoogle()
  env.DOJI_GOOGLE_API = googleApi
  env.DOJI_UPDATES_URL = `${await startUpdates()}/latest.json`
  const appBefore = await fileHash()
  if (long) env.DOJI_TELEGRAM_API = await startTelegram()
  else env.DOJI_OFFLINE = '1'
  const running = startApp()

  const folder = (await waitFor((line) => line.startsWith('data in '), 'la carpeta de datos', START_LIMIT_MS)).slice('data in '.length)
  if ((await realpath(folder)) !== (await realpath(dir))) fail(`la app usa ${folder} y no la carpeta de prueba ${dir}`)
  console.log('la app usa la carpeta de datos de prueba y no la de nadie')

  await waitFor((line) => line === `doji ready: settings with ${expected} lists`, 'que la interfaz se dibujara y core leyera los ajustes', START_LIMIT_MS)
  console.log(`la interfaz se dibuja y core, dentro de la ventana, lee los ajustes del archivo (listas de seguimiento: ${expected})`)

  await waitFor((line) => line === 'alerts: watching 1 alerts on 1 symbols', 'que la app empezara a vigilar la alerta', START_LIMIT_MS)
  console.log('Rust recibe el plan de alertas de la página y vigila una alerta en un símbolo')

  await checkDoor()

  await rejectForeignUpdate(appBefore)

  await signInWithGoogle(googleApi)

  await saveExports()

  await talkToAi()

  await hide()

  await talkToAiHidden()

  let table: string[] = []
  if (long) {
    table = await hiddenWatch()
    console.log(`la ventana estuvo oculta ${minutes} minutos y Rust oyó precios de Yahoo en cada uno`)
    await talkToAiAfterHiding()
  }

  const mark = output.length
  order(`prices ${SYMBOL}=${BELOW}`)
  await sleep(500)
  order(`prices ${SYMBOL}=${ABOVE}`)
  await waitFor((line) => line === `alert fired: ${SYMBOL} up through ${LEVEL} at ${ABOVE}`, 'que la alerta saltara con la ventana oculta', FIRE_LIMIT_MS, mark)
  console.log('con la ventana oculta, Rust detecta el cruce y dispara la alerta')

  if (long) {
    const message = await telegramGot(FIRE_LIMIT_MS)
    if (!message) fail(`el Telegram de prueba no recibió el aviso en ${FIRE_LIMIT_MS / 1000} s`)
    const body = JSON.parse(message?.body ?? '{}') as { chat_id?: number; text?: string }
    if (message?.path !== `/bot${TOKEN}/sendMessage`) fail(`el aviso fue a ${message?.path}`)
    if (body.chat_id !== CHAT) fail(`el aviso fue al chat ${body.chat_id}`)
    if (body.text !== EXPECTED_TELEGRAM) fail(`el texto de Telegram fue «${body.text}» y debía ser «${EXPECTED_TELEGRAM}»`)
    console.log(`Telegram recibe el aviso: ${body.text}`)
  }

  const whileHidden = await recordedIn(RECORD_LIMIT_MS)
  if (whileHidden !== null) {
    console.log(`la página anota la alerta en los ajustes con la ventana oculta, a los ${whileHidden} ms`)
  } else {
    console.log('con la ventana oculta la página no anotó la alerta en 15 s (¿se durmió?)')
    const shown = output.length
    order('show')
    await waitFor((line) => line === 'doji shown', 'que la ventana se mostrara', CLOSE_LIMIT_MS, shown)
    const afterShow = await recordedIn(SHOWN_RECORD_LIMIT_MS)
    if (afterShow === null) fail('la página no anotó la alerta en los ajustes ni al abrir la ventana')
    console.log(`al abrir la ventana la página anota la alerta, a los ${afterShow} ms`)
  }

  if (long) {
    const shown = output.length
    order('show')
    await waitFor((line) => line === 'doji shown', 'que la ventana se mostrara', CLOSE_LIMIT_MS, shown)
    console.log('"Open doji" enseña la ventana')
  }

  const state = await savedState()
  const events = state.alertHistory.filter((item) => item.symbol === SYMBOL && item.level === LEVEL)
  if (events.length !== 1) fail(`el historial tiene ${events.length} avisos de la alerta y debía tener uno`)
  const line = state.lines[SYMBOL]?.find((item) => item.id === 'watched')
  if (!line || 'alert' in line) fail('la línea sigue con la alerta armada tras dispararse')
  console.log('el historial tiene el aviso una vez y la línea ya no tiene la alerta armada')

  await held.ai?.close()
  held.ai = null

  const closing = Date.now()
  const closed = new Promise<void>((done) => (ended.exit === null ? running.once('exit', () => done()) : done()))
  order('quit')
  let late: NodeJS.Timeout | undefined
  const tooLate = new Promise<never>((_, reject) => {
    late = setTimeout(() => reject(new Error(`la app no se cerró en ${CLOSE_LIMIT_MS / 1000} s`)), CLOSE_LIMIT_MS)
  })
  await Promise.race([closed, tooLate]).finally(() => clearTimeout(late))
  const took = Date.now() - closing
  if (ended.exit?.code !== 0) fail(`la app se cerró con el código ${ended.exit?.code} y la señal ${ended.exit?.signal}`)
  if (!output.includes('doji closed after saving')) fail('la app no se cerró por el camino de guardar')
  if (output.some((line) => line.includes('without waiting'))) fail('la app se cerró sin esperar a la página')
  console.log(`"Quit doji" guarda lo pendiente y sale en ${took} ms`)

  if (existsSync(join(dir, 'mcp.json'))) fail('mcp.json sigue en la carpeta de datos tras cerrar')
  console.log('al cerrar la app borra mcp.json y cierra la puerta')

  const kept = await savedState()
  if (kept.watchlists?.length !== expected + 1) fail(`los ajustes de la carpeta de prueba tienen ${kept.watchlists?.length} listas tras cerrar y debían tener ${expected + 1}: las ${expected} y la de la IA`)
  console.log('los ajustes siguen enteros tras cerrar, con la lista de la IA')
  if ((await fileHash()) !== appBefore) fail('el archivo de la app cambió durante la prueba')
  console.log('el archivo de la app no cambió')
  await openedByAi()
  await restartForNewVersion(expected + 1)
  if (long) console.log(`resumen de la ventana oculta:\n${table.join('\n')}`)
  console.log('todo correcto: la app arranca, rechaza una actualización que no es de doji, entra con Google, exporta, contesta a la IA por MCP, vigila con la ventana oculta, avisa, usa la carpeta de prueba, cierra guardando, la IA la abre si está cerrada y se reinicia cuando hay una versión nueva')
} catch (error) {
  console.error(`falló la prueba de la app de escritorio: ${error instanceof Error ? error.message : String(error)}`)
  if (output.length > 0) console.error(`lo que imprimió la app:\n${output.join('\n')}`)
  if (errors.length > 0) console.error(`lo que dijo por el canal de errores:\n${errors.join('\n')}`)
  process.exitCode = 1
} finally {
  await held.ai?.close().catch(() => undefined)
  // mcp.json names an app that another program or a restart opened, even if the run failed before noting it.
  for (const pid of new Set([held.reopened, (await doorFile().catch(() => null))?.pid])) {
    if (pid && isAlive(pid) && (await isApp(pid))) process.kill(pid)
  }
  await stopChild()
  servers.forEach((server) => server.close())
  await rm(dir, { recursive: true, force: true })
  await rm(saveDir, { recursive: true, force: true })
}
