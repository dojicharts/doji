import { afterEach, expect, test, vi } from 'vitest'
import { weeksBackTo } from './calendarWeeks'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

const at = (zone: string, moment: string): void => {
  vi.stubEnv('TZ', zone)
  vi.useFakeTimers()
  vi.setSystemTime(Date.parse(moment))
}

test('Should count the weeks from the local Monday in the first hour of a Monday east of UTC', () => {
  at('Europe/Madrid', '2026-11-30T00:30:00+01:00')
  expect(weeksBackTo('2026-10-30')).toBe(5)
})

test('Should count the weeks from the local Sunday late on a Sunday west of UTC', () => {
  at('America/New_York', '2026-11-29T20:00:00-05:00')
  expect(weeksBackTo('2026-10-30')).toBe(4)
})

test('Should count the weeks from the local day at UTC+14', () => {
  at('Pacific/Kiritimati', '2026-11-30T08:00:00+14:00')
  expect(weeksBackTo('2026-10-30')).toBe(5)
})
