import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createNodeClock } from './clock'

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-23T12:00:00Z') })
})

afterEach(() => {
  vi.useRealTimers()
})

test('Should tell the time in milliseconds', () => {
  const clock = createNodeClock()
  expect(clock.now()).toBe(Date.parse('2026-11-23T12:00:00Z'))
  vi.advanceTimersByTime(1_500)
  expect(clock.now()).toBe(Date.parse('2026-11-23T12:00:01.500Z'))
})

test('Should run a timer once when its time comes, unless it is cleared first', () => {
  const clock = createNodeClock()
  const ran: string[] = []
  clock.setTimer(() => ran.push('kept'), 100)
  const dropped = clock.setTimer(() => ran.push('dropped'), 100)
  clock.clearTimer(dropped)
  vi.advanceTimersByTime(99)
  expect(ran).toEqual([])
  vi.advanceTimersByTime(1_000)
  expect(ran).toEqual(['kept'])
})

test('Should run something again and again until told to stop', () => {
  const run = vi.fn()
  const stop = createNodeClock().every(run, 100)
  vi.advanceTimersByTime(350)
  expect(run).toHaveBeenCalledTimes(3)
  stop()
  vi.advanceTimersByTime(350)
  expect(run).toHaveBeenCalledTimes(3)
})
