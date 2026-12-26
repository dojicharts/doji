// Measures the web app in a separate headless Chrome against server.ts and its simulated market.
//   npm run perf -- [--only start,idle,...] [--runs 5] [--profile full|series] [--out results.json]
//                   [--dist <built app>] [--readable <app built without minifying, for the renders>]
// Without --dist it builds both into a temporary folder: dist/ is left alone.
import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import type { Browser, CDPSession, Page } from 'playwright-core'
import { launchBrowser } from '../browser'
import { built, oneOf, runsAsked } from './args'
import { PERF_SYMBOLS, nameOf } from './market'
import { type Probe, installProbe, isReady } from './page'
import { type Report, add, machine, save, summarize } from './report'
import { PROFILES } from './state'

const ROOT = resolve(import.meta.dirname, '../..')
const SCENARIOS = ['start', 'idle', 'live', 'live-quiet', 'renders', 'switch', 'gestures', 'memory', 'requests', 'sizes'] as const
type Scenario = (typeof SCENARIOS)[number]

const WINDOW_MS = 15_000
const RATE = 40
// Prefetched symbols and history kept by the page: the new ones must be past both.
const NEW_FROM = 40

const { values } = parseArgs({
  options: {
    only: { type: 'string' },
    runs: { type: 'string', default: '5' },
    profile: { type: 'string', default: 'full' },
    dist: { type: 'string' },
    readable: { type: 'string' },
    out: { type: 'string' },
  },
})
const runs = runsAsked(values.runs)
oneOf('profile', values.profile, PROFILES)
const wanted: Scenario[] = values.only ? (values.only.split(',') as Scenario[]) : [...SCENARIOS]
const unknown = wanted.filter((name) => !SCENARIOS.includes(name))
if (unknown.length > 0) throw new Error(`Unknown scenario: ${unknown.join(', ')}. There are ${SCENARIOS.join(', ')}`)

const sleep = (ms: number): Promise<void> => new Promise((wake) => setTimeout(wake, ms))

const run = (args: string[]): Promise<void> =>
  new Promise((done, failed) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] })
    children.add(child)
    child.on('exit', (code) => (code === 0 ? done() : failed(new Error(`${args.join(' ')} ended with ${code}`))))
  })

const buildInto = async (outDir: string, extra: string[] = []): Promise<string> => {
  await run(['node_modules/vite/bin/vite.js', 'build', '--outDir', outDir, '--emptyOutDir', ...extra])
  return outDir
}

type Stats = {
  provider: Record<string, { requests: number; bytes: number }>
  repeated: [string, number][]
  cpu: { user: number; system: number }
  memory: { rss: number; heapUsed: number }
}

type Server = { url: string; ask: (query?: string) => Promise<Stats>; stop: () => Promise<void> }

const given = {
  dist: values.dist === undefined ? null : built('dist', values.dist, 'index.html'),
  readable: values.readable === undefined ? null : built('readable', values.readable, 'index.html'),
}

const work = await mkdtemp(join(tmpdir(), 'doji-perf-'))
const children = new Set<ChildProcess>()
// Also when it is stopped halfway, with Ctrl+C: what it started and what it wrote go with it.
process.on('exit', () => {
  children.forEach((child) => child.kill())
  rmSync(work, { recursive: true, force: true, maxRetries: 5 })
})
;['SIGINT', 'SIGTERM', 'SIGHUP'].forEach((signal) => process.on(signal, () => process.exit(1)))

const startServer = async (dist: string): Promise<Server> => {
  const data = await mkdtemp(join(work, 'data-'))
  const child = spawn(process.execPath, ['--expose-gc', '--import', 'tsx', 'scripts/perf/server.ts', '--data', data, '--dist', dist, '--profile', values.profile], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  children.add(child)
  const port = await new Promise<number>((done, failed) => {
    child.stdout.on('data', (chunk: Buffer) => {
      const found = /PORT (\d+)/.exec(chunk.toString())
      if (found) done(Number(found[1]))
    })
    child.on('exit', (code) => failed(new Error(`the server ended with ${code}`)))
  })
  const url = `http://127.0.0.1:${port}`
  return {
    url,
    ask: async (query = '') => (await (await fetch(`${url}/__perf?${query}`)).json()) as Stats,
    stop: async () => {
      const ended = new Promise((done) => child.once('exit', done))
      child.kill()
      await ended
      children.delete(child)
      await rm(data, { recursive: true, force: true, maxRetries: 5 })
    },
  }
}

const historiesOf = (stats: Stats): number => (stats.provider['chart-full']?.requests ?? 0) + (stats.provider['chart-tail']?.requests ?? 0)

// The histories that the columns and the prefetch ask for are in once the provider is no longer asked for more.
const settle = async (server: Server): Promise<void> => {
  for (let last = -1, asked = historiesOf(await server.ask()); asked !== last; asked = historiesOf(await server.ask())) {
    last = asked
    await sleep(3500)
  }
}

type Open = { page: Page; cdp: CDPSession; metrics: () => Promise<Record<string, number>>; close: () => Promise<void> }

let browser: Browser

const open = async (probe: boolean): Promise<Open> => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
  const page = await context.newPage()
  // tsx names functions with a helper that the page does not have.
  await page.addInitScript({ content: `var __name = (value) => value;${probe ? `(${installProbe.toString()})()` : ''}` })
  const cdp = await context.newCDPSession(page)
  await cdp.send('Performance.enable')
  const metrics = async (): Promise<Record<string, number>> =>
    Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]))
  return { page, cdp, metrics, close: () => context.close() }
}

const ready = (page: Page) => page.waitForFunction(isReady, PERF_SYMBOLS.length, { polling: 'raf', timeout: 60_000 })

const boot = async (server: Server, probe = false): Promise<Open> => {
  const opened = await open(probe)
  await opened.page.goto(server.url)
  await ready(opened.page)
  await settle(server)
  await sleep(2000)
  return opened
}

const report: Report = { meta: machine(), metrics: {} }

const withServer = async (dist: string, use: (server: Server) => Promise<void>): Promise<void> => {
  const server = await startServer(dist)
  try {
    await use(server)
  } finally {
    await server.stop()
  }
}

const start = async (dist: string): Promise<void> => {
  for (let i = 0; i < runs; i += 1) {
    await withServer(dist, async (server) => {
      const { page, metrics, close } = await open(false)
      // Chrome starts its counters again with each document.
      const since = async (label: string) => {
        await ready(page)
        add(report, `start.${label} ready ms`, await page.evaluate(() => performance.now()))
        add(report, `start.${label} script ms`, (await metrics()).ScriptDuration * 1000)
      }
      await page.goto(server.url)
      await since('cold')
      await settle(server)
      await page.reload()
      await since('reload')
      await close()
    })
  }
}

type Spent = { task: number; script: number; style: number; layout: number; server: number }

const spentIn = async (server: Server, { metrics }: Open, ms: number): Promise<Spent> => {
  const [stats, before, from] = [await server.ask(), await metrics(), Date.now()]
  await sleep(ms)
  const [after, later] = [await metrics(), await server.ask()]
  const seconds = (Date.now() - from) / 1000
  const per = (name: string) => ((after[name] - before[name]) * 1000) / seconds
  return {
    task: per('TaskDuration'),
    script: per('ScriptDuration'),
    style: per('RecalcStyleDuration'),
    layout: per('LayoutDuration'),
    server: (later.cpu.user + later.cpu.system - stats.cpu.user - stats.cpu.system) / 1000 / seconds,
  }
}

const atRate = async (dist: string, name: Scenario, rate: number, mode: 'with-active' | 'without-active'): Promise<void> => {
  await withServer(dist, async (server) => {
    for (let i = 0; i < runs; i += 1) {
      const opened = await boot(server)
      await server.ask(`rate=${rate}&mode=${mode}`)
      await sleep(1500)
      const spent = await spentIn(server, opened, WINDOW_MS)
      await server.ask('rate=0')
      for (const [metric, value] of Object.entries(spent)) add(report, `${name}.${metric === 'server' ? 'server cpu' : metric} ms/s`, value)
      await opened.close()
    }
  })
}

const probeOf = <T>(page: Page, call: keyof Probe): Promise<T> =>
  page.evaluate((name) => (window as unknown as { perfProbe: Record<string, () => unknown> }).perfProbe[name](), call) as Promise<T>

const renders = async (dist: string): Promise<void> => {
  await withServer(dist, async (server) => {
    for (let i = 0; i < runs; i += 1) {
      const opened = await boot(server, true)
      await server.ask(`rate=${RATE}`)
      await sleep(1500)
      await probeOf(opened.page, 'countRenders')
      await sleep(10_000)
      const counted = await probeOf<{ commits: number; renders: number; by: Record<string, number> }>(opened.page, 'renders')
      await server.ask('rate=0')
      add(report, 'renders.commits in 10 s', counted.commits)
      add(report, 'renders.components in 10 s', counted.renders)
      for (const name of ['SymbolRow', 'LastPrice', 'FlagPicker', 'SectionRow', 'Watchlist', 'TopBar', 'LeftToolbar', 'ChartView', 'Workspace']) {
        add(report, `renders.${name} in 10 s`, counted.by[name] ?? 0)
      }
      await opened.close()
    }
  })
}

const rowOf = (page: Page, index: number) => page.locator(`button[title="${nameOf(PERF_SYMBOLS[index])}"]`)

const median = (list: number[]): number => summarize(list).median

const switching = async (dist: string): Promise<void> => {
  await withServer(dist, async (server) => {
    for (let i = 0; i < runs; i += 1) {
      const { page, metrics, close } = await boot(server)
      const timeOf = async (act: () => Promise<void>, ms: number): Promise<number> => {
        const before = (await metrics()).TaskDuration
        await act()
        await sleep(ms)
        return ((await metrics()).TaskDuration - before) * 1000
      }
      for (let at = 1; at <= 4; at += 1) {
        await rowOf(page, at).click()
        await sleep(500)
      }
      const kept: number[] = []
      for (let at = 0; at < 12; at += 1) kept.push(await timeOf(() => page.keyboard.press(at % 6 < 3 ? 'ArrowUp' : 'ArrowDown'), 700))
      const fresh: number[] = []
      for (let at = NEW_FROM; at < NEW_FROM + 8; at += 1) fresh.push(await timeOf(() => rowOf(page, at).click(), 1500))
      await rowOf(page, 0).click()
      await sleep(1500)
      const timeframes: number[] = []
      for (const name of ['W', 'M', 'D', 'W', 'M', 'D', 'W', 'M', 'D']) {
        timeframes.push(await timeOf(() => page.getByRole('button', { name, exact: true }).click(), 700))
      }
      add(report, 'switch.kept symbol ms', median(kept))
      add(report, 'switch.new symbol ms', median(fresh))
      add(report, 'switch.timeframe ms', median(timeframes))
      await close()
    }
  })
}

const gestures = async (dist: string): Promise<void> => {
  await withServer(dist, async (server) => {
    for (let i = 0; i < runs; i += 1) {
      const { page, metrics, close } = await boot(server, true)
      const box = (await page.locator('.tv-lightweight-charts').first().boundingBox())!
      const [left, x, y] = [box.x, box.x + box.width / 2, box.y + box.height / 4]
      const measure = async (name: string, act: () => Promise<void>) => {
        await probeOf(page, 'betweenRefreshes')
        const asked = await probeOf<number>(page, 'refreshes')
        const before = (await metrics()).TaskDuration
        await probeOf(page, 'watchFrames')
        await act()
        const frames = await probeOf<{ median: number; p95: number; longTasks: number }>(page, 'frames')
        if ((await probeOf<number>(page, 'refreshes')) !== asked) throw new Error(`A refresh fell inside the ${name} gesture: run it again`)
        add(report, `gestures.${name} task ms`, ((await metrics()).TaskDuration - before) * 1000)
        add(report, `gestures.${name} frame median ms`, frames.median)
        add(report, `gestures.${name} frame p95 ms`, frames.p95)
        add(report, `gestures.${name} long tasks`, frames.longTasks)
      }
      await measure('hover', async () => {
        for (let at = 0; at < 120; at += 1) {
          await page.mouse.move(left + 100 + at * 5, y)
          await sleep(16)
        }
      })
      await page.mouse.move(x, y)
      await measure('pan', async () => {
        await page.mouse.down()
        for (let at = 0; at < 120; at += 1) {
          await page.mouse.move(x + Math.sin(at / 10) * 200, y)
          await sleep(16)
        }
        await page.mouse.up()
      })
      await measure('zoom', async () => {
        for (let at = 0; at < 80; at += 1) {
          await page.mouse.wheel(0, at % 40 < 20 ? 60 : -60)
          await sleep(16)
        }
      })
      await close()
    }
  })
}

const memory = async (dist: string): Promise<void> => {
  for (let i = 0; i < runs; i += 1) {
    await withServer(dist, async (server) => {
      const { page, cdp, metrics, close } = await boot(server)
      for (let round = 1; round <= 3; round += 1) {
        for (let at = 0; at < 30; at += 1) {
          await rowOf(page, at).click()
          await sleep(400)
        }
        await rowOf(page, 0).click()
        await sleep(2000)
        await cdp.send('HeapProfiler.collectGarbage')
        await cdp.send('HeapProfiler.collectGarbage')
        const now = await metrics()
        await server.ask('gc=1')
        add(report, `memory.round ${round} page heap MB`, now.JSHeapUsedSize / 1e6)
        add(report, `memory.round ${round} page nodes`, now.Nodes)
        add(report, `memory.round ${round} page listeners`, now.JSEventListeners)
        add(report, `memory.round ${round} server rss MB`, (await server.ask()).memory.rss / 1e6)
      }
      await close()
    })
  }
}

const requests = async (dist: string): Promise<void> => {
  for (let i = 0; i < runs; i += 1) {
    await withServer(dist, async (server) => {
      const { page, close } = await open(false)
      let seen: Record<string, { requests: number; bytes: number }> = {}
      page.on('requestfinished', (request) => {
        const path = new URL(request.url()).pathname.replace(/^\/assets\/.*/, '/assets/*')
        const into = seen
        void request.sizes().then(({ responseBodySize }) => {
          const count = (into[path] ??= { requests: 0, bytes: 0 })
          count.requests += 1
          count.bytes += responseBodySize
        })
      })
      const note = (label: string, asked: typeof seen, provider: Stats['provider'], before: Stats['provider'] = {}) => {
        for (const [path, count] of Object.entries(asked)) {
          add(report, `requests.${label} page ${path}`, count.requests)
          add(report, `requests.${label} page ${path} KB`, count.bytes / 1000)
        }
        for (const [kind, count] of Object.entries(provider)) {
          add(report, `requests.${label} provider ${kind}`, count.requests - (before[kind]?.requests ?? 0))
          add(report, `requests.${label} provider ${kind} KB`, (count.bytes - (before[kind]?.bytes ?? 0)) / 1000)
        }
      }
      await page.goto(server.url)
      await ready(page)
      await settle(server)
      const started = await server.ask()
      note('start', seen, started.provider)
      seen = {}
      await server.ask(`rate=${RATE}`)
      await sleep(60_000)
      await server.ask('rate=0')
      const later = await server.ask()
      note('60 s', seen, later.provider, started.provider)
      report.meta['repeated requests to the provider'] = JSON.stringify(later.repeated.slice(0, 8))
      await close()
    })
  }
}

const filesUnder = async (folder: string): Promise<string[]> =>
  (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))

const javascriptOf = async (dist: string, label: string): Promise<void> => {
  const scripts = await Promise.all((await filesUnder(dist)).filter((file) => file.endsWith('.js')).map((file) => readFile(file)))
  add(report, `sizes.${label} JavaScript KB`, scripts.reduce((sum, file) => sum + file.length, 0) / 1000)
  add(report, `sizes.${label} JavaScript gzip KB`, scripts.reduce((sum, file) => sum + gzipSync(file).length, 0) / 1000)
}

// The app as it is released, if `npm run native:build` has built it.
const APP = join(ROOT, 'apps/native/src-tauri/target/release/bundle/macos/doji.app')

const sizes = async (dist: string): Promise<void> => {
  await javascriptOf(dist, 'web')
  const native = join(work, 'native')
  await run(['node_modules/vite/bin/vite.js', 'build', '--config', 'apps/native/vite.config.ts', '--outDir', native, '--emptyOutDir'])
  await javascriptOf(native, 'desktop')
  if (!existsSync(APP)) return
  const bytes = await Promise.all((await filesUnder(APP)).map(async (file) => (await stat(file)).size))
  add(report, 'sizes.desktop .app KB', bytes.reduce((sum, size) => sum + size, 0) / 1000)
  add(report, 'sizes.desktop binary KB', (await stat(join(APP, 'Contents/MacOS/doji'))).size / 1000)
}

try {
  const dist = given.dist ?? (await buildInto(join(work, 'dist')))
  const readable = wanted.includes('renders') ? (given.readable ?? (await buildInto(join(work, 'readable'), ['--minify', 'false']))) : ''
  report.meta.app = given.dist ?? 'built from the tree of the tool'
  browser = await launchBrowser()
  report.meta.chrome = browser.version()
  report.meta.profile = values.profile
  const scenarios: Record<Scenario, () => Promise<void>> = {
    start: () => start(dist),
    idle: () => atRate(dist, 'idle', 0, 'with-active'),
    live: () => atRate(dist, 'live', RATE, 'with-active'),
    'live-quiet': () => atRate(dist, 'live-quiet', RATE, 'without-active'),
    renders: () => renders(readable),
    switch: () => switching(dist),
    gestures: () => gestures(dist),
    memory: () => memory(dist),
    requests: () => requests(dist),
    sizes: () => sizes(dist),
  }
  for (const name of wanted) {
    const from = Date.now()
    await scenarios[name]()
    console.log(`${name}: done in ${Math.round((Date.now() - from) / 1000)} s`)
    if (values.out) await save(report, values.out)
  }
  await browser.close()
  report.meta['load at the end'] = machine().load
  if (values.out) await save(report, values.out)
  for (const [name, list] of Object.entries(report.metrics)) {
    const { median: middle, min, max } = summarize(list)
    console.log(`${name.padEnd(56)} ${middle} (${min}–${max}, ${list.length} runs)`)
  }
} finally {
  await rm(work, { recursive: true, force: true, maxRetries: 5 })
}
