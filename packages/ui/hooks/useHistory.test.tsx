import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { History, Quote } from '../../shared/types'
import { type HistoryStore, createHistoryStore } from './historyStore'
import { useHistory } from './useHistory'

let store: HistoryStore = createHistoryStore()

beforeEach(() => {
  store = createHistoryStore()
})

const historyOf = (symbol: string, close = 1): History => ({
  info: { symbol, name: symbol, exchange: 'NYSE' },
  bars: [{ time: '2026-11-23', open: 1, high: 1, low: 1, close, volume: 1 }],
  splits: [],
  fetchedAt: new Date().toISOString(),
  stale: false,
})

const failWith = (code: string) => Promise.reject(Object.assign(new Error(code), { code }))

afterEach(() => {
  vi.useRealTimers()
})

test('Should load the history of the symbol', async () => {
  const fetcher = vi.fn(async (symbol: string) => historyOf(symbol))
  const { result } = renderHook(() => useHistory('AAPL', undefined, fetcher, store))
  expect(result.current.status).toBe('loading')
  await waitFor(() => expect(result.current.status).toBe('ready'))
  expect(result.current.history?.info.symbol).toBe('AAPL')
})

test('Should never show the previous symbol while the next one loads', async () => {
  const fetcher = vi.fn(async (symbol: string) => historyOf(symbol))
  const { result, rerender } = renderHook(({ symbol }) => useHistory(symbol, undefined, fetcher, store), { initialProps: { symbol: 'AAPL' } })
  await waitFor(() => expect(result.current.status).toBe('ready'))
  rerender({ symbol: 'MSFT' })
  expect(result.current.status).toBe('loading')
  expect(result.current.history).toBe(null)
  await waitFor(() => expect(result.current.history?.info.symbol).toBe('MSFT'))
})

test('Should ignore a slow answer for a symbol that is no longer shown', async () => {
  let releaseSlow: (history: History) => void = () => undefined
  const slow = new Promise<History>((resolve) => {
    releaseSlow = resolve
  })
  const fetcher = vi.fn((symbol: string) => (symbol === 'AAPL' ? slow : Promise.resolve(historyOf(symbol))))
  const { result, rerender } = renderHook(({ symbol }) => useHistory(symbol, undefined, fetcher, store), { initialProps: { symbol: 'AAPL' } })
  rerender({ symbol: 'MSFT' })
  await waitFor(() => expect(result.current.history?.info.symbol).toBe('MSFT'))
  await act(async () => releaseSlow(historyOf('AAPL')))
  expect(result.current.history?.info.symbol).toBe('MSFT')
})

test('Should report the error code when the first load fails', async () => {
  const { result } = renderHook(() => useHistory('NOEXISTE', undefined, () => failWith('not_found'), store))
  await waitFor(() => expect(result.current.status).toBe('error'))
  expect(result.current.errorCode).toBe('not_found')
  expect(result.current.history).toBe(null)
})

test('Should stop asking for a symbol that does not exist', async () => {
  vi.useFakeTimers()
  const fetcher = vi.fn(() => failWith('not_found'))
  const { result } = renderHook(() => useHistory('NOEXISTE', undefined, fetcher, store))
  await act(async () => vi.advanceTimersByTimeAsync(10))
  await act(async () => vi.advanceTimersByTimeAsync(60_000))
  expect(result.current.errorCode).toBe('not_found')
  expect(fetcher).toHaveBeenCalledTimes(1)
})

test('Should keep trying while the data is merely unavailable', async () => {
  vi.useFakeTimers()
  const fetcher = vi.fn(() => failWith('unavailable'))
  renderHook(() => useHistory('AAPL', undefined, fetcher, store))
  await act(async () => vi.advanceTimersByTimeAsync(10))
  await act(async () => vi.advanceTimersByTimeAsync(30_000))
  expect(fetcher).toHaveBeenCalledTimes(3)
})

test('Should load again on retry', async () => {
  const fetcher = vi
    .fn<(symbol: string) => Promise<History>>()
    .mockImplementationOnce(() => failWith('unavailable'))
    .mockImplementation(async (symbol) => historyOf(symbol))
  const { result } = renderHook(() => useHistory('AAPL', undefined, fetcher, store))
  await waitFor(() => expect(result.current.status).toBe('error'))
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.status).toBe('ready'))
})

test('Should refresh every fifteen seconds while the tab is visible', async () => {
  vi.useFakeTimers()
  const fetcher = vi
    .fn<(symbol: string) => Promise<History>>()
    .mockImplementationOnce(async (symbol) => historyOf(symbol, 1))
    .mockImplementation(async (symbol) => historyOf(symbol, 2))
  const { result } = renderHook(() => useHistory('AAPL', undefined, fetcher, store))
  await act(async () => vi.advanceTimersByTimeAsync(10))
  expect(result.current.history?.bars[0].close).toBe(1)
  await act(async () => vi.advanceTimersByTimeAsync(15_000))
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(result.current.history?.bars[0].close).toBe(2)
})

test('Should keep the same list of bars when a refresh brings the same ones, with its new date', async () => {
  vi.useFakeTimers()
  let asked = 0
  const fetcher = vi.fn(async (symbol: string) => ({ ...historyOf(symbol), fetchedAt: String((asked += 1)) }))
  const { result } = renderHook(() => useHistory('AAPL', undefined, fetcher, store))
  await act(async () => vi.advanceTimersByTimeAsync(10))
  const first = result.current.history
  await act(async () => vi.advanceTimersByTimeAsync(15_000))
  expect(result.current.history?.fetchedAt).toBe('2')
  expect(result.current.history?.bars).toBe(first?.bars)
  expect(store.get('AAPL')?.bars).toBe(first?.bars)
})

test('Should keep what is on screen when a refresh fails', async () => {
  vi.useFakeTimers()
  const fetcher = vi
    .fn<(symbol: string) => Promise<History>>()
    .mockImplementationOnce(async (symbol) => historyOf(symbol))
    .mockImplementation(() => failWith('unavailable'))
  const { result } = renderHook(() => useHistory('AAPL', undefined, fetcher, store))
  await act(async () => vi.advanceTimersByTimeAsync(10))
  await act(async () => vi.advanceTimersByTimeAsync(15_000))
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(result.current.status).toBe('ready')
  expect(result.current.history?.info.symbol).toBe('AAPL')
})

test('Should not refresh while the tab is hidden', async () => {
  vi.useFakeTimers()
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  const fetcher = vi.fn(async (symbol: string) => historyOf(symbol))
  renderHook(() => useHistory('AAPL', undefined, fetcher, store))
  await act(async () => vi.advanceTimersByTimeAsync(180_000))
  expect(fetcher).toHaveBeenCalledTimes(1)
  visibility.mockRestore()
})

test('Should keep every history it loads', async () => {
  const fetcher = vi.fn(async (symbol: string) => historyOf(symbol, 7))
  const { result } = renderHook(() => useHistory('AAPL', undefined, fetcher, store))
  await waitFor(() => expect(result.current.status).toBe('ready'))
  expect(store.get('AAPL')?.bars[0].close).toBe(7)
})

test('Should show at once a history it already keeps', () => {
  const kept = historyOf('MSFT', 3)
  store.keep('MSFT', kept)
  const fetcher = vi.fn(() => new Promise<History>(() => undefined))
  const { result } = renderHook(() => useHistory('MSFT', undefined, fetcher, store))
  expect(result.current.status).toBe('ready')
  expect(result.current.history).toBe(kept)
})

test('Should switch at once to a symbol whose history it keeps', async () => {
  const kept = historyOf('MSFT', 3)
  store.keep('MSFT', kept)
  const pending = new Promise<History>(() => undefined)
  const fetcher = vi.fn((symbol: string) => (symbol === 'MSFT' ? pending : Promise.resolve(historyOf(symbol))))
  const { result, rerender } = renderHook(({ symbol }) => useHistory(symbol, undefined, fetcher, store), {
    initialProps: { symbol: 'AAPL' },
  })
  await waitFor(() => expect(result.current.status).toBe('ready'))
  rerender({ symbol: 'MSFT' })
  expect(result.current.status).toBe('ready')
  expect(result.current.history).toBe(kept)
})

test('Should still ask for fresh data after showing a kept history, and show it when it arrives', async () => {
  store.keep('MSFT', historyOf('MSFT', 3))
  const fetcher = vi.fn(async (symbol: string) => historyOf(symbol, 9))
  const { result } = renderHook(() => useHistory('MSFT', undefined, fetcher, store))
  expect(result.current.history?.bars[0].close).toBe(3)
  await waitFor(() => expect(result.current.history?.bars[0].close).toBe(9))
  expect(fetcher).toHaveBeenCalledWith('MSFT')
  expect(store.get('MSFT')?.bars[0].close).toBe(9)
})

test('Should keep showing a kept history when the fresh data cannot be loaded', async () => {
  const kept = historyOf('MSFT', 3)
  store.keep('MSFT', kept)
  const fetcher = vi.fn(() => failWith('unavailable'))
  const { result } = renderHook(() => useHistory('MSFT', undefined, fetcher, store))
  await waitFor(() => expect(fetcher).toHaveBeenCalled())
  await act(async () => undefined)
  expect(result.current.status).toBe('ready')
  expect(result.current.history).toEqual({ ...kept, stale: true })
  expect(store.get('MSFT')).toBe(kept)
})

const pending = () => new Promise<History>(() => undefined)

test('Should admit only a recent download when no quote confirms the close', () => {
  vi.useFakeTimers()
  const now = Date.parse('2026-11-23T21:00:00Z')
  vi.setSystemTime(now)
  for (const [age, stale, status] of [[14_999, false, 'ready'], [15_000, false, 'loading'], [-1, false, 'loading'], [0, true, 'loading']] as const) {
    store.keep('MSFT', { ...historyOf('MSFT'), fetchedAt: new Date(now - age).toISOString(), stale })
    const { result, unmount } = renderHook(() => useHistory('MSFT', undefined, pending, store))
    expect(result.current.status).toBe(status)
    unmount()
  }
})

const tradedAt = Date.parse('2026-11-23T17:00:00Z')
const regular = (time: number, price = 9): Quote => ({ symbol: 'MSFT', price, time, timezone: 'UTC', change: 1, changePercent: 1 })

test('Should wait through an incompatible response and recover when the matching bars arrive', async () => {
  vi.useFakeTimers()
  const kept = { ...historyOf('MSFT', 3), tradedAt }
  store.keep('MSFT', kept)
  const quote = regular(tradedAt + 86_400_000)
  const today = { ...historyOf('MSFT', 9), tradedAt: quote.time, bars: [{ ...kept.bars[0], close: 9, time: '2026-11-24' }] }
  const fetcher = vi.fn().mockResolvedValueOnce(kept).mockResolvedValue(today)
  const { result } = renderHook(() => useHistory('MSFT', quote, fetcher, store))
  expect(result.current.status).toBe('loading')
  await act(async () => vi.advanceTimersByTimeAsync(0))
  expect(result.current.status).toBe('loading')
  expect(result.current.history).toBeNull()
  expect(result.current.loadingQuote).toBe(quote)
  await act(async () => vi.advanceTimersByTimeAsync(15_000))
  expect(result.current.history?.bars.at(-1)?.close).toBe(9)
  expect(fetcher).toHaveBeenCalledTimes(2)
})

test('Should keep the first tick on screen until the bars for its session arrive, even before the first poll', async () => {
  vi.useFakeTimers()
  const kept = { ...historyOf('MSFT', 3), tradedAt, timezone: 'America/New_York' }
  const tick = { ...regular(tradedAt + 86_400_000), timezone: undefined }
  const today = { ...kept, bars: [{ ...kept.bars[0], close: 8, time: '2026-11-24' }] }
  const ask = vi.fn().mockResolvedValueOnce(kept).mockResolvedValue(today)
  const { result } = renderHook(() => useHistory('MSFT', tick, ask, store))
  expect(result.current.loadingQuote?.price).toBe(9)
  await act(async () => vi.advanceTimersByTimeAsync(0))
  expect(result.current.status).toBe('loading')
  expect(result.current.history).toBeNull()
  expect(result.current.loadingQuote?.price).toBe(9)
  await act(async () => vi.advanceTimersByTimeAsync(15_000))
  expect(result.current.history).toBe(today)
})

test('Should wait for a time zone when a newer trade disagrees with a recent bar', () => {
  const kept = { ...historyOf('MSFT', 3), tradedAt }
  store.keep('MSFT', kept)
  const tick: Quote = { ...regular(tradedAt + 1), timezone: undefined }
  const { result, rerender } = renderHook((quote: Quote) => useHistory('MSFT', quote, pending, store), { initialProps: tick })
  expect(result.current.history).toBeNull()
  expect(result.current.loadingQuote?.price).toBe(9)
  rerender(regular(tradedAt + 1))
  expect(result.current.history).toBe(kept)
})

test('Should show the chart when the quote rounds the same trade to the displayed precision', async () => {
  const saved = { ...historyOf('MSFT', 337.3299865722656), tradedAt }
  store.keep('MSFT', saved)
  const { result } = renderHook(() => useHistory('MSFT', regular(tradedAt, 337.33), async () => saved, store))
  expect(result.current.history).toBe(saved)
  await act(async () => undefined)
  expect(result.current.status).toBe('ready')
})

test('Should keep an equal-time disagreement pending even after the response, and reevaluate the next tick', async () => {
  const kept = { ...historyOf('MSFT', 3), tradedAt }
  store.keep('MSFT', kept)
  const fetcher = vi.fn(async () => kept)
  const { result, rerender } = renderHook((quote: Quote) => useHistory('MSFT', quote, fetcher, store), {
    initialProps: regular(tradedAt),
  })
  await act(async () => undefined)
  expect(result.current.history).toBeNull()
  expect(result.current.loadingQuote?.price).toBe(9)
  rerender(regular(tradedAt + 1))
  expect(result.current.status).toBe('ready')
  expect(fetcher).toHaveBeenCalledTimes(1)
})

test('Should label the saved session when the network fails while waiting for the next one', async () => {
  const saved = { ...historyOf('MSFT', 3), tradedAt }
  store.keep('MSFT', saved)
  const { result } = renderHook(() => useHistory('MSFT', regular(tradedAt + 86_400_000), () => failWith('unavailable'), store))
  expect(result.current.history).toBeNull()
  await waitFor(() => expect(result.current.history).toEqual({ ...saved, stale: true }))
})

test('Should never use another symbol as an initial history, response or fallback', async () => {
  const other = historyOf('AAPL')
  vi.spyOn(store, 'get').mockReturnValue(other)
  const { result } = renderHook(() => useHistory('MSFT', undefined, async () => other, store))
  expect(result.current.history).toBeNull()
  await waitFor(() => expect(result.current.status).toBe('error'))
  expect(result.current.history).toBeNull()
  expect(store.has('MSFT')).toBe(false)
})

test('Should preserve the right symbol in the store if its source replies with another one', async () => {
  const saved = historyOf('msft', 3)
  store.keep('MSFT', saved)
  const { result } = renderHook(() => useHistory('MSFT', undefined, async () => historyOf('AAPL', 7), store))
  expect(result.current.history).toBe(saved)
  await waitFor(() => expect(result.current.history).toEqual({ ...saved, stale: true }))
  expect(store.get('MSFT')).toBe(saved)
})

test('Should wait for a new close or a confirming trade without restarting the request', () => {
  const kept = { ...historyOf('MSFT', 3), fetchedAt: 'invalid', tradedAt: Date.parse('2026-11-23T17:00:00Z') }
  store.keep('MSFT', kept)
  const quote: Quote = { symbol: 'MSFT', price: 9, time: kept.tradedAt + 1, timezone: 'UTC', change: 1, changePercent: 1 }
  const fetcher = vi.fn(pending)
  const { result, rerender } = renderHook((price: Quote | undefined) => useHistory('MSFT', price, fetcher, store))
  expect(result.current.history).toBeNull()
  rerender({ ...quote, time: kept.tradedAt })
  expect(result.current.history).toBeNull()
  rerender(quote)
  expect(result.current.history).toBe(kept)
  expect(fetcher).toHaveBeenCalledTimes(1)
})

test('Should skip the old close and recover from a failed refresh with a dated copy', async () => {
  vi.useFakeTimers()
  const kept = { ...historyOf('MSFT', 3), fetchedAt: new Date(Date.now() - 60_000).toISOString() }
  store.keep('MSFT', kept)
  const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(historyOf('MSFT', 9))
  const { result } = renderHook(() => useHistory('MSFT', undefined, fetcher, store))
  expect(result.current.history).toBeNull()
  await act(async () => vi.advanceTimersByTimeAsync(0))
  expect(result.current.history).toEqual({ ...kept, stale: true })
  expect(store.get('MSFT')).toBe(kept)
  await act(async () => vi.advanceTimersByTimeAsync(15_000))
  expect(result.current.history?.stale).toBe(false)
  expect(result.current.history?.bars[0].close).toBe(9)
})

test('Should ignore cancelled requests even on returning to the same symbol', async () => {
  const replies: ((value: History) => void)[] = []
  const fetcher = () => new Promise<History>((resolve) => replies.push(resolve))
  const { result, rerender } = renderHook(({ symbol }) => useHistory(symbol, undefined, fetcher, store), { initialProps: { symbol: 'AAPL' } })
  rerender({ symbol: 'MSFT' })
  rerender({ symbol: 'KO' })
  await act(async () => replies[2](historyOf('KO')))
  await act(async () => replies[1](historyOf('MSFT')))
  expect(result.current.history?.info.symbol).toBe('KO')
  expect(store.has('MSFT')).toBe(false)
  rerender({ symbol: 'AAPL' })
  await act(async () => replies[3](historyOf('AAPL', 9)))
  await act(async () => replies[0](historyOf('AAPL', 3)))
  expect(result.current.history?.bars[0].close).toBe(9)
  expect(store.get('AAPL')?.bars[0].close).toBe(9)
})

test('Should not let a late response undo a more recent refresh', async () => {
  vi.useFakeTimers()
  const replies: ((value: History) => void)[] = []
  const fetcher = () => new Promise<History>((resolve) => replies.push(resolve))
  const { result } = renderHook(() => useHistory('MSFT', undefined, fetcher, store))
  await act(async () => vi.advanceTimersByTimeAsync(15_000))
  await act(async () => replies[1](historyOf('MSFT', 9)))
  await act(async () => replies[0](historyOf('MSFT', 3)))
  expect(result.current.history?.bars[0].close).toBe(9)
  expect(store.get('MSFT')?.bars[0].close).toBe(9)
})
