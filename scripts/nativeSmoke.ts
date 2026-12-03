import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { richState } from '../packages/shared/stateSamples'

const START_LIMIT_MS = 60_000
const CLOSE_LIMIT_MS = 4000
const KILL_AFTER_MS = 5000

const release = resolve(import.meta.dirname, '../apps/native/src-tauri/target/release')

const appPath = (): string => {
  if (process.env.DOJI_NATIVE_APP) return process.env.DOJI_NATIVE_APP
  if (process.platform === 'darwin') return join(release, 'bundle/macos/doji.app/Contents/MacOS/doji')
  return join(release, process.platform === 'win32' ? 'doji.exe' : 'doji')
}

const app = appPath()
if (!existsSync(app)) {
  console.error('Build it first: npm run native:build')
  process.exit(1)
}

const expected = richState().watchlists.length
const dir = await mkdtemp(join(tmpdir(), 'doji-native-smoke-'))
await writeFile(join(dir, 'state.json'), JSON.stringify(richState()))

const output: string[] = []
const errors: string[] = []
const heard = new Set<() => void>()
let child: ChildProcess | null = null
const ended: { exit: { code: number | null; signal: NodeJS.Signals | null } | null } = { exit: null }

const fail = (message: string): never => {
  throw new Error(message)
}

const waitFor = (found: (line: string) => boolean, what: string, limitMs: number): Promise<string> =>
  new Promise((done, reject) => {
    const look = (): void => {
      const unreadable = output.find((line) => line.startsWith('doji ready: settings unreadable'))
      const line = output.find(found)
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

const stopChild = async (): Promise<void> => {
  const running = child
  if (!running || ended.exit !== null) return
  running.kill('SIGTERM')
  const forced = setTimeout(() => running.kill('SIGKILL'), KILL_AFTER_MS)
  await new Promise<void>((done) => running.once('exit', () => done()))
  clearTimeout(forced)
}

try {
  child = spawn(app, [], {
    env: { ...process.env, DOJI_DATA_DIR: dir, DOJI_OFFLINE: '1', DOJI_TEST_HOOKS: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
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

  const closing = Date.now()
  const closed = new Promise<void>((done) => (ended.exit === null ? running.once('exit', () => done()) : done()))
  running.stdin?.write('close\n')
  let late: NodeJS.Timeout | undefined
  const tooLate = new Promise<never>((_, reject) => {
    late = setTimeout(() => reject(new Error(`la app no se cerró en ${CLOSE_LIMIT_MS / 1000} s`)), CLOSE_LIMIT_MS)
  })
  await Promise.race([closed, tooLate]).finally(() => clearTimeout(late))
  const took = Date.now() - closing
  if (ended.exit?.code !== 0) fail(`la app se cerró con el código ${ended.exit?.code} y la señal ${ended.exit?.signal}`)
  if (!output.includes('doji closed after saving')) fail('la app no se cerró por el camino de guardar')
  if (output.some((line) => line.includes('without waiting'))) fail('la app se cerró sin esperar a la página')
  console.log(`al cerrar la ventana guarda lo pendiente y sale en ${took} ms`)

  const kept = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as { watchlists?: unknown[] }
  if (kept.watchlists?.length !== expected) fail('los ajustes de la carpeta de prueba cambiaron al cerrar')
  console.log('los ajustes siguen enteros tras cerrar')
  console.log('todo correcto: la app arranca, sirve la interfaz, usa la carpeta de prueba y cierra guardando')
} catch (error) {
  console.error(`falló la prueba de la app de escritorio: ${error instanceof Error ? error.message : String(error)}`)
  if (output.length > 0) console.error(`lo que imprimió la app:\n${output.join('\n')}`)
  if (errors.length > 0) console.error(`lo que dijo por el canal de errores:\n${errors.join('\n')}`)
  process.exitCode = 1
} finally {
  await stopChild()
  await rm(dir, { recursive: true, force: true })
}
