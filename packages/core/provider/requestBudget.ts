export type RequestBudget = { take: () => boolean; pause: (ms: number) => void }

// What a free plan allows, counted over sliding windows. It lives in memory: after a restart, the provider's own refusal is
// what holds.
export const createRequestBudget = (windows: { max: number; ms: number }[], now: () => Date): RequestBudget => {
  const longest = Math.max(...windows.map((window) => window.ms))
  let taken: number[] = []
  let pausedUntil = 0

  const take = (): boolean => {
    const at = now().getTime()
    taken = taken.filter((time) => at - time < longest)
    const full = windows.some(({ max, ms }) => taken.filter((time) => at - time < ms).length >= max)
    if (full || at < pausedUntil) return false
    taken.push(at)
    return true
  }

  const pause = (ms: number): void => {
    pausedUntil = now().getTime() + ms
  }

  return { take, pause }
}
