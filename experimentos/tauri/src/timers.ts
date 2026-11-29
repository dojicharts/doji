import { log } from './log'

export const startTimers = (): void => {
  let laps = 0
  let last = performance.now()
  let maxGap = 0
  setInterval(() => {
    const now = performance.now()
    maxGap = Math.max(maxGap, now - last)
    last = now
    laps += 1
  }, 200)
  setInterval(() => {
    log(`js-timer: n=${laps} max_gap_ms=${Math.round(maxGap)} visibility=${document.visibilityState}`)
    laps = 0
    maxGap = 0
  }, 60_000)
  document.addEventListener('visibilitychange', () => log(`js:visibilitychange ${document.visibilityState}`))
}
