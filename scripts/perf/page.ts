// What the measurements put inside the page: in Chrome, added before the app loads; in the measuring build of the
// desktop app, imported before it. installProbe and isReady go to Chrome as their own source, so neither may use
// anything from outside itself.

export type Renders = { commits: number; renders: number; by: Record<string, number> }

export type Frames = { frames: number; median: number; p95: number; longTasks: number }

// What the desktop app tells the script that measures it, through files of its data folder.
export type Phases = { phases: { name: string; at: number }[]; metrics: Record<string, number> }

export const PHASES_FILE = 'perf-phases.json'
export const MODE_FILE = 'perf-mode.json'

export type Probe = {
  countRenders: () => void
  renders: () => Renders
  watchFrames: () => void
  frames: () => Frames
}

export const installProbe = (): void => {
  type Fiber = { tag: number; flags: number; type: unknown; child: Fiber | null; sibling: Fiber | null; alternate: Fiber | null }
  // Function and class components, forwardRef and memo: what React calls to render.
  const COMPONENTS = [0, 1, 11, 14, 15]
  const PERFORMED_WORK = 1
  const counted: Renders = { commits: 0, renders: 0, by: {} }
  let counting = false

  const nameOf = (fiber: Fiber): string => {
    const type = fiber.type as { displayName?: string; name?: string; type?: unknown; render?: unknown } | null
    const inner = (type?.type ?? type?.render ?? type) as { displayName?: string; name?: string } | null
    return type?.displayName ?? inner?.displayName ?? inner?.name ?? 'anonymous'
  }

  const count = (fiber: Fiber): void => {
    if (!COMPONENTS.includes(fiber.tag)) return
    counted.renders += 1
    const name = nameOf(fiber)
    counted.by[name] = (counted.by[name] ?? 0) + 1
  }

  const mounted = (fiber: Fiber): void => {
    count(fiber)
    for (let child = fiber.child; child; child = child.sibling) mounted(child)
  }

  // A child that is the same object as before was not looked at: React left that whole part as it was.
  const updated = (next: Fiber, previous: Fiber): void => {
    if (next === previous) return
    if (next.flags & PERFORMED_WORK) count(next)
    if (next.child === previous.child) return
    for (let child = next.child; child; child = child.sibling) {
      if (child.alternate) updated(child, child.alternate)
      else mounted(child)
    }
  }

  Object.assign(window, {
    __REACT_DEVTOOLS_GLOBAL_HOOK__: {
      supportsFiber: true,
      renderers: new Map(),
      inject: () => 1,
      onCommitFiberUnmount: () => undefined,
      onPostCommitFiberRoot: () => undefined,
      onScheduleFiberRoot: () => undefined,
      onCommitFiberRoot: (_id: number, root: { current: Fiber }) => {
        if (!counting) return
        counted.commits += 1
        if (root.current.alternate) updated(root.current, root.current.alternate)
        else mounted(root.current)
      },
    },
  })

  let times: number[] = []
  let long = 0
  let watching = 0
  let observer: PerformanceObserver | null = null

  const probe: Probe = {
    countRenders: () => {
      Object.assign(counted, { commits: 0, renders: 0, by: {} })
      counting = true
    },
    renders: () => {
      counting = false
      return counted
    },
    watchFrames: () => {
      times = []
      long = 0
      watching += 1
      const run = watching
      let last: number | null = null
      const frame = (at: number): void => {
        if (run !== watching) return
        if (last !== null) times.push(at - last)
        last = at
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
      // WebKit has no long tasks to tell.
      if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
        observer = new PerformanceObserver((list) => {
          long += list.getEntries().length
        })
        observer.observe({ type: 'longtask' })
      }
    },
    frames: () => {
      watching += 1
      observer?.disconnect()
      const sorted = [...times].sort((a, b) => a - b)
      const at = (share: number): number => Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0) * 10) / 10
      return { frames: sorted.length, median: at(0.5), p95: at(0.95), longTasks: long }
    },
  }
  Object.assign(window, { perfProbe: probe })
}

// The list and the chart can be used: every row of the list has its change, the chart is drawn and nothing is loading.
export const isReady = (rows: number): boolean => {
  const active = document.querySelector('button[aria-current="true"]')
  if (!active || document.querySelectorAll('canvas').length <= 5 || /Loading( \S+)?…/.test(document.body.textContent ?? '')) return false
  const listed = active.closest('ul')?.querySelectorAll('li > button:first-of-type') ?? []
  return [...listed].filter((row) => row.textContent?.includes('%')).length >= rows
}
