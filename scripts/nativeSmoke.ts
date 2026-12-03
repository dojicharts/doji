import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { type Server, createServer } from 'node:http'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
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
    indicatorAlerts: {},
    lines: { [SYMBOL]: [{ kind: 'hline', id: 'watched', pane: 'price', value: LEVEL, alert: true, text: NOTE }] },
  })

const expected = richState().watchlists.length
const dir = await mkdtemp(join(tmpdir(), 'doji-native-smoke-'))
await writeFile(join(dir, 'state.json'), JSON.stringify(testState()))
if (long) await writeFile(join(dir, 'telegram.json'), JSON.stringify({ token: TOKEN, bot: 'doji_test_bot', chatId: CHAT }))

const output: string[] = []
const errors: string[] = []
const heard = new Set<() => void>()
let child: ChildProcess | null = null
const servers: Server[] = []
const sent: { path: string; body: string }[] = []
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
  const env: Record<string, string> = { ...process.env, DOJI_DATA_DIR: dir, DOJI_TEST_HOOKS: '1' } as Record<string, string>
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
  if (long) console.log(`resumen de la ventana oculta:\n${table.join('\n')}`)
  console.log('todo correcto: la app arranca, vigila con la ventana oculta, avisa, usa la carpeta de prueba y cierra guardando')
} catch (error) {
  console.error(`falló la prueba de la app de escritorio: ${error instanceof Error ? error.message : String(error)}`)
  if (output.length > 0) console.error(`lo que imprimió la app:\n${output.join('\n')}`)
  if (errors.length > 0) console.error(`lo que dijo por el canal de errores:\n${errors.join('\n')}`)
  process.exitCode = 1
} finally {
  await stopChild()
  servers.forEach((server) => server.close())
  await rm(dir, { recursive: true, force: true })
}
