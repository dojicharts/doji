import { expect, test } from 'vitest'
import { translator } from '../../shared/i18n/translate'
import { timeAgo } from './timeAgo'

const en = translator('en')
const es = translator('es')
const NOW = Date.parse('2026-11-25T15:00:00Z')

test('Should say how long ago something happened, shorter the closer it is', () => {
  expect(timeAgo(NOW - 30_000, NOW, en)).toBe('just now')
  expect(timeAgo(NOW - 5 * 60_000, NOW, en)).toBe('5m ago')
  expect(timeAgo(NOW - 3 * 3_600_000, NOW, en)).toBe('3h ago')
  expect(timeAgo(NOW - 2 * 86_400_000, NOW, en)).toBe('2d ago')
  expect(timeAgo(NOW - 10 * 86_400_000, NOW, en)).toBe('Nov 15')
})

test('Should say it in Spanish, with the month of an older day in Spanish too', () => {
  expect(timeAgo(NOW - 30_000, NOW, es)).toBe('ahora mismo')
  expect(timeAgo(NOW - 5 * 60_000, NOW, es)).toBe('hace 5 min')
  expect(timeAgo(NOW - 3 * 3_600_000, NOW, es)).toBe('hace 3 h')
  expect(timeAgo(NOW - 2 * 86_400_000, NOW, es)).toBe('hace 2 d')
  expect(timeAgo(NOW - 10 * 86_400_000, NOW, es)).toBe('15 nov')
})
