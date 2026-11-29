import { expect, test } from 'vitest'
import { createRequestBudget } from './requestBudget'

const setup = (windows: { max: number; ms: number }[]) => {
  const clock = { ms: Date.parse('2026-11-29T12:00:00Z') }
  const budget = createRequestBudget(windows, () => new Date(clock.ms))
  const takes = (times: number) => Array.from({ length: times }, () => budget.take()).filter(Boolean).length
  return { budget, clock, takes }
}

test('Should give no more than the window allows and free each request as it leaves the window', () => {
  const { budget, clock, takes } = setup([{ max: 2, ms: 1000 }])
  expect(budget.take()).toBe(true)
  clock.ms += 600
  expect(takes(3)).toBe(1)
  clock.ms += 399
  expect(budget.take()).toBe(false)
  clock.ms += 1
  expect(takes(3)).toBe(1)
})

test('Should hold every window at once and count nothing when one of them is full', () => {
  const { clock, takes } = setup([
    { max: 3, ms: 60_000 },
    { max: 2, ms: 1000 },
  ])
  expect(takes(5)).toBe(2)
  clock.ms += 1000
  expect(takes(5)).toBe(1)
  clock.ms += 58_999
  expect(takes(5)).toBe(0)
  clock.ms += 1
  expect(takes(5)).toBe(2)
})

test('Should give nothing while paused', () => {
  const { budget, clock } = setup([{ max: 5, ms: 1000 }])
  budget.pause(60_000)
  clock.ms += 59_999
  expect(budget.take()).toBe(false)
  clock.ms += 1
  expect(budget.take()).toBe(true)
})
