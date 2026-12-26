import { expect, it } from 'vitest'
import type { Bar, History } from '../../shared/types'
import { keepHistory } from './keepHistory'

const bar = (time: string, close: number): Bar => ({ time, open: 10, high: 12, low: 9, close, volume: 100 })

const history = (changes: Partial<History> = {}): History => ({
  info: { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' },
  bars: [bar('2026-06-08', 10), bar('2026-06-09', 11), bar('2026-06-10', 12)],
  splits: [{ date: '2020-08-31', numerator: 4, denominator: 1 }],
  dividends: [{ date: '2026-05-10', amount: 0.25 }],
  fetchedAt: '2026-06-10T18:00:00.000Z',
  stale: false,
  ...changes,
})

it('Should keep the lists of bars, dividends and splits when they are the same, and take the rest from the new history', () => {
  const known = history()

  const kept = keepHistory(known, history({ fetchedAt: '2026-06-10T18:00:15.000Z', stale: true, tradedAt: 5, source: 'Finnhub' }))

  expect(kept.bars).toBe(known.bars)
  expect(kept.dividends).toBe(known.dividends)
  expect(kept.splits).toBe(known.splits)
  expect(kept).toEqual(history({ fetchedAt: '2026-06-10T18:00:15.000Z', stale: true, tradedAt: 5, source: 'Finnhub' }))
})

it.each([
  ['the last bar changes', history({ bars: [bar('2026-06-08', 10), bar('2026-06-09', 11), bar('2026-06-10', 13)] })],
  ['a bar in the middle changes', history({ bars: [bar('2026-06-08', 10), bar('2026-06-09', 99), bar('2026-06-10', 12)] })],
  ['there is one bar more', history({ bars: [...history().bars, bar('2026-06-11', 14)] })],
  ['a dividend changes', history({ dividends: [{ date: '2026-05-10', amount: 0.3 }] })],
  ['the dividends go', history({ dividends: undefined })],
  ['a split is added', history({ splits: [...history().splits, { date: '2026-06-01', numerator: 2, denominator: 1 }] })],
])('Should take the new history whole when %s', (_what, next) => {
  expect(keepHistory(history(), next)).toBe(next)
})

it('Should take the new history when there was none', () => {
  const next = history()

  expect(keepHistory(null, next)).toBe(next)
})
