import { type ChildProcess, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { type Server, type ServerResponse, createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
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

const output: string[] = []
const errors: string[] = []
const heard = new Set<() => void>()
let child: ChildProcess | null = null
const servers: Server[] = []
const sent: { path: string; body: string }[] = []
const updatesAsked: string[] = []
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
  const config = await saved(['Settings', 'Export settings'])
  if (!/^doji-config-\d{4}-\d{2}-\d{2}\.json$/.test(config.name)) fail(`nombre de los ajustes inesperado: ${config.name}`)
  const lists = (JSON.parse(config.bytes.toString('utf8')) as { watchlists?: unknown[] }).watchlists?.length
  if (lists !== expected) fail(`los ajustes guardados tienen ${lists} listas y debían tener ${expected}`)
  console.log(`la app guarda los ajustes exportados enteros (${config.bytes.length} bytes)`)

  const csv = await saved(['Watchlists', 'Export as CSV'])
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
  const env: Record<string, string> = { ...process.env, DOJI_DATA_DIR: dir, DOJI_TEST_HOOKS: '1', DOJI_SAVE_DIR: saveDir } as Record<string, string>
  const googleApi = await startGoogle()
  env.DOJI_GOOGLE_API = googleApi
  env.DOJI_UPDATES_URL = `${await startUpdates()}/latest.json`
  const appBefore = await fileHash()
  if (long) env.DOJI_TELEGRAM_API = await startTelegram()
  else env.DOJI_OFFLINE = '1'
  child = spawn(app, [], { env, stdio: ['pipe', 'pipe', 'pipe'] })
  const running = child
  createInterface({ input: running.stderr as NodeJS.ReadableStream }).on('line', (line) => errors.push(line))
  const lines = createInterface({ input: running.stdout as NodeJS.ReadableStream })
  lines.on('line', (line) => {
    output.push(line)
    for (const look of [...heard]) look()
  })
  running.on('exit', (code, signal) => {
    ended.exit = { code, signal }
    for (const look of [...heard]) look()
  })

  const folder = (await waitFor((line) => line.startsWith('data in '), 'la carpeta de datos', START_LIMIT_MS)).slice('data in '.length)
  if ((await realpath(folder)) !== (await realpath(dir))) fail(`la app usa ${folder} y no la carpeta de prueba ${dir}`)
  console.log('la app usa la carpeta de datos de prueba y no la de nadie')

  await waitFor((line) => line === `doji ready: settings with ${expected} lists`, 'que la interfaz se dibujara y core leyera los ajustes', START_LIMIT_MS)
  console.log(`la interfaz se dibuja y core, dentro de la ventana, lee los ajustes del archivo (listas de seguimiento: ${expected})`)

  await waitFor((line) => line === 'alerts: watching 1 alerts on 1 symbols', 'que la app empezara a vigilar la alerta', START_LIMIT_MS)
  console.log('Rust recibe el plan de alertas de la página y vigila una alerta en un símbolo')

  await rejectForeignUpdate(appBefore)

  await signInWithGoogle(googleApi)

  await saveExports()

  await hide()

  let table: string[] = []
  if (long) {
    table = await hiddenWatch()
    console.log(`la ventana estuvo oculta ${minutes} minutos y Rust oyó precios de Yahoo en cada uno`)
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

  const kept = await savedState()
  if (kept.watchlists?.length !== expected) fail('los ajustes de la carpeta de prueba cambiaron al cerrar')
  console.log('los ajustes siguen enteros tras cerrar')
  if ((await fileHash()) !== appBefore) fail('el archivo de la app cambió durante la prueba')
  console.log('el archivo de la app no cambió')
  if (long) console.log(`resumen de la ventana oculta:\n${table.join('\n')}`)
  console.log('todo correcto: la app arranca, rechaza una actualización que no es de doji, entra con Google, exporta, vigila con la ventana oculta, avisa, usa la carpeta de prueba y cierra guardando')
} catch (error) {
  console.error(`falló la prueba de la app de escritorio: ${error instanceof Error ? error.message : String(error)}`)
  if (output.length > 0) console.error(`lo que imprimió la app:\n${output.join('\n')}`)
  if (errors.length > 0) console.error(`lo que dijo por el canal de errores:\n${errors.join('\n')}`)
  process.exitCode = 1
} finally {
  await stopChild()
  servers.forEach((server) => server.close())
  await rm(dir, { recursive: true, force: true })
  await rm(saveDir, { recursive: true, force: true })
}
