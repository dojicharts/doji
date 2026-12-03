import type { Clock } from '../../../packages/core/ports'

export const createWindowClock = (): Clock => ({
  now: () => Date.now(),
  setTimer: (run, ms) => globalThis.setTimeout(run, ms),
  clearTimer: (timer) => globalThis.clearTimeout(timer as number),
  every: (run, ms) => {
    const timer = globalThis.setInterval(run, ms)
    return () => globalThis.clearInterval(timer)
  },
})
