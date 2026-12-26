// Measures the desktop app on macOS: a build of it over the simulated market, with its own identifier and a temporary
// data folder, whose window it shows. Leave that window in sight until it is done.
//   npm run perf:native -- --build <folder>     builds that app into the folder (Rust: a few minutes the first time)
//   npm run perf:native -- --app <doji-perf.app> [--runs 5] [--only start] [--out results.json]
//   npm run perf:native                          does both, in a temporary folder
// CARGO_TARGET_DIR keeps what Rust compiles from one build to the next.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, platform, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { built, oneOf, runsAsked } from './args'
import { createMarket } from './market'
import { MODE_FILE, PHASES_FILE, type Phases } from './page'
import { type Report, add, machine, save, summarize } from './report'
import { perfState } from './state'

const ROOT = resolve(import.meta.dirname, '../..')
const IDENTIFIER = 'io.github.dojicharts.doji.perf'
const APP_NAME = 'doji-perf'
const RUN_LIMIT_MS = 6 * 60_000
// What WebKit keeps of this app, which only this script runs.
const WEBKIT_FOLDERS = ['WebKit', 'Caches', 'HTTPStorages'].map((folder) => join(homedir(), 'Library', folder, IDENTIFIER))

if (platform() !== 'darwin') throw new Error('The desktop measurements only run on macOS')

const { values } = parseArgs({
  options: {
    build: { type: 'string' },
    app: { type: 'string' },
    runs: { type: 'string', default: '5' },
    only: { type: 'string' },
    out: { type: 'string' },
  },
})

const sleep = (ms: number): Promise<void> => new Promise((wake) => setTimeout(wake, ms))

const run = (command: string, args: string[], cwd: string, env: Record<string, string> = {}): Promise<void> =>
  new Promise((done, failed) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: 'inherit' })
    child.on('exit', (code) => (code === 0 ? done() : failed(new Error(`${command} ${args.join(' ')} ended with ${code}`))))
  })

const build = async (into: string): Promise<string> => {
  const folder = resolve(into)
  const dist = join(folder, 'dist')
  const target = process.env.CARGO_TARGET_DIR ?? join(folder, 'target')
  await run(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--config', 'scripts/perf/native.vite.config.ts', '--outDir', dist, '--emptyOutDir'], ROOT)
  const config = join(folder, 'tauri.perf.json')
  await writeFile(config, JSON.stringify({ productName: APP_NAME, identifier: IDENTIFIER, build: { frontendDist: dist, beforeBuildCommand: null } }))
  await run(process.execPath, [join(ROOT, 'node_modules/@tauri-apps/cli/tauri.js'), 'build', '--ci', '--config', config], join(ROOT, 'apps/native'), {
    CARGO_TARGET_DIR: target,
  })
  const app = join(folder, `${APP_NAME}.app`)
  await rm(app, { recursive: true, force: true })
  await cp(join(target, 'release/bundle/macos', `${APP_NAME}.app`), app, { recursive: true, verbatimSymlinks: true })
  return app
}

const running = new Set<ChildProcess>()
const scratch = new Set<string>()
// Also when it is stopped halfway, with Ctrl+C: the app is closed before what it wrote is taken away.
process.on('exit', () => {
  running.forEach((child) => child.kill('SIGKILL'))
  scratch.forEach((folder) => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))
})
;['SIGINT', 'SIGTERM', 'SIGHUP'].forEach((signal) => process.on(signal, () => process.exit(1)))

type Processes = Record<string, number>

const webKitProcesses = (): Map<number, string> => {
  const list = execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' })
  return new Map(
    list.split('\n').flatMap((line) => {
      const found = /^\s*(\d+)\s+.*com\.apple\.WebKit\.(WebContent|GPU|Networking)\b/.exec(line)
      return found ? [[Number(found[1]), found[2]] as const] : []
    }),
  )
}

type Usage = Record<string, { cpu: number; rss: number }>

// The CPU time each process has had, in ms, and the memory it holds, in MB.
const usageOf = (processes: Processes): Usage => {
  const list = execFileSync('ps', ['-o', 'pid=,time=,rss=', '-p', Object.values(processes).join(',')], { encoding: 'utf8' })
  const byPid = new Map(
    list.trim().split('\n').map((line) => {
      const [pid, time, rss] = line.trim().split(/\s+/)
      const seconds = time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
      return [Number(pid), { cpu: seconds * 1000, rss: Number(rss) / 1024 }] as const
    }),
  )
  return Object.fromEntries(Object.entries(processes).flatMap(([name, pid]) => (byPid.has(pid) ? [[name, byPid.get(pid)!]] : [])))
}

type Launched = { told: Phases; usage: Map<string, Usage>; readyLineMs: number | null; launchedAt: number }

// Opens the app on the folder, shows its window and follows its phases until it says it is done.
const launch = async (app: string, data: string): Promise<Launched> => {
  const before = webKitProcesses()
  await rm(join(data, PHASES_FILE), { force: true })
  const launchedAt = Date.now()
  const child: ChildProcess = spawn(join(app, 'Contents/MacOS/doji'), [], {
    env: { ...process.env, DOJI_DATA_DIR: data, DOJI_TEST_HOOKS: '1', DOJI_OFFLINE: '' },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const exited = new Promise<void>((done) => child.once('exit', () => done()))
  running.add(child)
  let readyLineMs: number | null = null
  child.stdout!.on('data', (chunk: Buffer) => {
    if (readyLineMs === null && chunk.toString().includes('doji ready')) readyLineMs = Date.now() - launchedAt
  })
  child.stdin!.write('show\n')

  const usage = new Map<string, Usage>()
  let processes: Processes | null = null
  let told: Phases = { phases: [], metrics: {} }
  try {
    for (let seen = 0; ; await sleep(100)) {
      if (Date.now() - launchedAt > RUN_LIMIT_MS) throw new Error(`The app said nothing more after ${told.phases.at(-1)?.name ?? 'starting'}`)
      if (child.exitCode !== null) throw new Error(`The app ended with ${child.exitCode}`)
      try {
        told = JSON.parse(await readFile(join(data, PHASES_FILE), 'utf8')) as Phases
      } catch {
        continue
      }
      if (told.phases.length === seen) continue
      const fresh = told.phases.slice(seen).map((phase) => phase.name)
      seen = told.phases.length
      if (!processes) {
        const started = [...webKitProcesses()].filter(([pid]) => !before.has(pid))
        const kinds = started.map(([, kind]) => kind)
        if (kinds.length !== new Set(kinds).size) throw new Error('Other apps started WebKit processes meanwhile: run it again')
        processes = { app: child.pid!, ...Object.fromEntries(started.map(([pid, kind]) => [kind, pid])) }
      }
      const now = usageOf(processes)
      for (const name of fresh) usage.set(name, now)
      const failed = fresh.find((name) => name.startsWith('failed'))
      if (failed) throw new Error(`In the app: ${failed}`)
      if (fresh.includes('done')) break
    }
    child.stdin!.write('quit\n')
    await Promise.race([exited, sleep(10_000)])
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL')
    running.delete(child)
  }
  return { told, usage, readyLineMs, launchedAt }
}

const STEADY = ['idle', 'live', 'live-quiet']
const ACTIONS = ['switch kept symbol', 'switch new symbol', 'switch timeframe', 'gesture hover', 'gesture pan', 'gesture zoom']

const notePhases = (report: Report, { told, usage }: Launched): void => {
  told.phases.forEach(({ name, at }) => {
    const next = told.phases.find((phase) => phase.name === `${name} end`)
    if (next && (STEADY.includes(name) || ACTIONS.includes(name))) {
      const seconds = (next.at - at) / 1000
      for (const [kind, { cpu }] of Object.entries(usage.get(name) ?? {})) {
        const spent = (usage.get(next.name)?.[kind]?.cpu ?? cpu) - cpu
        if (STEADY.includes(name)) add(report, `${name}.${kind} cpu ms/s`, spent / seconds)
        else add(report, `${name}.${kind} cpu ms`, spent)
      }
    }
    if (name === 'idle' || /^memory round \d$/.test(name)) {
      for (const [kind, { rss }] of Object.entries(usage.get(name) ?? {})) add(report, `${name}.${kind} rss MB`, rss)
    }
  })
  for (const [name, value] of Object.entries(told.metrics)) add(report, name, value)
}

const measure = async (app: string): Promise<void> => {
  const report: Report = { meta: machine(), metrics: {} }
  const market = createMarket()
  report.meta.app = app
  WEBKIT_FOLDERS.forEach((folder) => scratch.add(folder))
  for (let i = 0; i < runs; i += 1) {
    const data = await mkdtemp(join(tmpdir(), 'doji-perf-native-'))
    scratch.add(data)
    await Promise.all(WEBKIT_FOLDERS.map((folder) => rm(folder, { recursive: true, force: true })))
    try {
      await writeFile(join(data, 'state.json'), JSON.stringify(perfState(market, 'full')))
      // A first start with nothing kept, and a second one over what the first left.
      for (const start of ['cold', 'again'] as const) {
        const only = start === 'again' || values.only === 'start'
        await writeFile(join(data, MODE_FILE), JSON.stringify({ mode: only ? 'start' : 'all' }))
        const launched = await launch(app, data)
        // A covered window is one WebKit neither draws nor keeps time for: nothing measured in it can be compared.
        if (launched.told.metrics['check.visible'] === 0) throw new Error('The window was out of sight: keep it in view and run it again')
        const ready = launched.told.phases.find((phase) => phase.name === 'ready')!
        add(report, `start.${start} usable ms`, ready.at - launched.launchedAt)
        if (launched.readyLineMs !== null) add(report, `start.${start} doji ready ms`, launched.readyLineMs)
        if (start === 'cold') notePhases(report, launched)
        else add(report, 'start.again page ready ms', launched.told.metrics['start.page ready ms'])
      }
    } finally {
      await rm(data, { recursive: true, force: true, maxRetries: 5 })
    }
    console.log(`run ${i + 1} of ${runs} done`)
    if (values.out) await save(report, values.out)
  }
  await Promise.all(WEBKIT_FOLDERS.map((folder) => rm(folder, { recursive: true, force: true })))
  report.meta['load at the end'] = machine().load
  if (values.out) await save(report, values.out)
  for (const [name, list] of Object.entries(report.metrics)) {
    const { median, min, max } = summarize(list)
    console.log(`${name.padEnd(56)} ${median} (${min}–${max}, ${list.length} runs)`)
  }
}

const runs = runsAsked(values.runs)
if (values.only !== undefined) oneOf('only', values.only, ['start'])

if (values.build) {
  console.log(await build(values.build))
} else if (values.app) {
  await measure(built('app', values.app, 'Contents/MacOS/doji'))
} else {
  const folder = await mkdtemp(join(tmpdir(), 'doji-perf-build-'))
  scratch.add(folder)
  try {
    await measure(await build(folder))
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 5 })
  }
}
