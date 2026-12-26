// The measurements inside the desktop app, which nothing outside can drive: WebKit has no protocol like Chrome's. It
// goes through the scenarios on its own and tells each phase in a file of its data folder, where native.ts reads it
// and measures the processes.
import { invoke } from '@tauri-apps/api/core'
import { PERF_SYMBOLS, nameOf } from './market'
import { market } from './nativeFakes'
import { MODE_FILE, PHASES_FILE, type Phases, type Probe, installProbe, isReady } from './page'

const WINDOW_MS = 15_000
const RATE = 40
const NEW_FROM = 40

installProbe()
const probe = (window as unknown as { perfProbe: Probe }).perfProbe

const told: Phases = { phases: [], metrics: {} }

const sleep = (ms: number): Promise<void> => new Promise((wake) => setTimeout(wake, ms))

// The script reads the file every 100 ms and measures at each new phase: two told at once would be measured as one.
const mark = async (name: string): Promise<void> => {
  told.phases.push({ name, at: Date.now() })
  await invoke('files_write', { name: PHASES_FILE, content: JSON.stringify(told), flushed: false })
  await sleep(300)
}

// What is measured goes from the mark of a phase to the mark of its end.
const phase = async (name: string, act: () => Promise<unknown>): Promise<void> => {
  await mark(name)
  await act()
  await mark(`${name} end`)
}

const modeAsked = async (): Promise<string> => {
  try {
    const bytes = await invoke<ArrayBuffer>('files_read', { name: MODE_FILE })
    return (JSON.parse(new TextDecoder().decode(bytes)) as { mode: string }).mode
  } catch {
    return 'all'
  }
}

const histories = (): number => {
  const { provider } = market.stats()
  return (provider['chart-full']?.requests ?? 0) + (provider['chart-tail']?.requests ?? 0)
}

const settle = async (): Promise<void> => {
  for (let last = -1; histories() !== last; ) {
    last = histories()
    await sleep(3500)
  }
}

const framesPerSecond = async (): Promise<number> => {
  probe.watchFrames()
  await sleep(2000)
  return probe.frames().frames / 2
}

const find = <T extends Element>(selector: string, text?: string): T => {
  const found = [...document.querySelectorAll<T>(selector)].find((element) => text === undefined || element.textContent === text)
  if (!found) throw new Error(`Nothing to use at ${selector} ${text ?? ''}`)
  return found
}

const rowClick = (index: number): void => find<HTMLButtonElement>(`button[title="${nameOf(PERF_SYMBOLS[index])}"]`).click()

const press = (key: string): void => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }))
}

const mouse = (type: string, x: number, y: number, buttons = 0): void => {
  const target = document.elementFromPoint(x, y) ?? document.body
  target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons, bubbles: true, cancelable: true, view: window }))
}

// What the chart shows now, to know whether a gesture moved it.
const drawn = (): string => [...document.querySelectorAll<HTMLCanvasElement>('.tv-lightweight-charts canvas')].map((canvas) => canvas.toDataURL()).join()

const gestures = async (): Promise<void> => {
  const box = find('.tv-lightweight-charts').getBoundingClientRect()
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 4]
  const measure = async (name: string, act: () => Promise<void>) => {
    await probe.betweenRefreshes()
    const asked = probe.refreshes()
    probe.watchFrames()
    await phase(`gesture ${name}`, act)
    const frames = probe.frames()
    if (probe.refreshes() !== asked) throw new Error(`A refresh fell inside the ${name} gesture: run it again`)
    told.metrics[`gestures.${name} frame median ms`] = frames.median
    told.metrics[`gestures.${name} frame p95 ms`] = frames.p95
  }
  mouse('mouseenter', x, y)
  await measure('hover', async () => {
    for (let at = 0; at < 120; at += 1) {
      mouse('mousemove', box.x + 100 + at * 5, y)
      await sleep(16)
    }
  })
  const before = drawn()
  await measure('pan', async () => {
    mouse('mousedown', x, y, 1)
    for (let at = 0; at < 120; at += 1) {
      mouse('mousemove', x + 30 + Math.sin(at / 10) * 200, y, 1)
      await sleep(16)
    }
    mouse('mouseup', x + 200, y)
  })
  told.metrics['check.pan moved the chart'] = drawn() === before ? 0 : 1
  const panned = drawn()
  await measure('zoom', async () => {
    for (let at = 0; at < 80; at += 1) {
      const target = document.elementFromPoint(x, y) ?? document.body
      target.dispatchEvent(new WheelEvent('wheel', { clientX: x, clientY: y, deltaY: at % 40 < 20 ? 60 : -60, bubbles: true, cancelable: true }))
      await sleep(16)
    }
  })
  told.metrics['check.zoom moved the chart'] = drawn() === panned ? 0 : 1
}

const steady = async (name: string, rate: number, mode: 'with-active' | 'without-active'): Promise<void> => {
  market.setTicks(rate, mode)
  await sleep(1500)
  await phase(name, () => sleep(WINDOW_MS))
}

const renders = async (): Promise<void> => {
  market.setTicks(RATE)
  await sleep(1500)
  probe.countRenders()
  await sleep(10_000)
  const counted = probe.renders()
  market.setTicks(0)
  told.metrics['renders.commits in 10 s'] = counted.commits
  told.metrics['renders.components in 10 s'] = counted.renders
  for (const name of ['SymbolRow', 'TopBar', 'ChartView', 'Workspace']) told.metrics[`renders.${name} in 10 s`] = counted.by[name] ?? 0
}

const switching = async (): Promise<void> => {
  for (let at = 1; at <= 4; at += 1) {
    rowClick(at)
    await sleep(500)
  }
  await phase('switch kept symbol', async () => {
    for (let at = 0; at < 12; at += 1) {
      press(at % 6 < 3 ? 'ArrowUp' : 'ArrowDown')
      await sleep(700)
    }
  })
  await phase('switch new symbol', async () => {
    for (let at = NEW_FROM; at < NEW_FROM + 8; at += 1) {
      rowClick(at)
      await sleep(1500)
    }
  })
  rowClick(0)
  await sleep(1500)
  await phase('switch timeframe', async () => {
    for (const name of ['W', 'M', 'D', 'W', 'M', 'D', 'W', 'M', 'D']) {
      find<HTMLButtonElement>('button[aria-pressed]', name).click()
      await sleep(700)
    }
  })
}

const memory = async (): Promise<void> => {
  for (let round = 1; round <= 3; round += 1) {
    for (let at = 0; at < 30; at += 1) {
      rowClick(at)
      await sleep(400)
    }
    rowClick(0)
    await sleep(4000)
    await mark(`memory round ${round}`)
  }
}

const run = async (): Promise<void> => {
  while (!isReady(PERF_SYMBOLS.length)) await sleep(20)
  told.metrics['start.page ready ms'] = Math.round(performance.now())
  await mark('ready')
  if ((await modeAsked()) === 'start') return mark('done')
  await settle()
  await sleep(2000)
  told.metrics['check.frames per second'] = await framesPerSecond()
  await steady('idle', 0, 'with-active')
  await steady('live', RATE, 'with-active')
  await steady('live-quiet', RATE, 'without-active')
  await renders()
  await sleep(2000)
  await switching()
  await gestures()
  await memory()
  told.metrics['check.visible'] = document.visibilityState === 'visible' ? 1 : 0
  await mark('done')
}

run().catch(async (error: unknown) => {
  told.metrics['check.failed'] = 1
  await mark(`failed: ${error instanceof Error ? error.message : String(error)}`)
})
