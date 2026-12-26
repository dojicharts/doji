import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { SymbolMetrics } from '../../shared/symbolMetrics'
import type { WatchMetricsAnswer } from '../api/client'
import { useWatchMetrics } from './useWatchMetrics'

const metrics = (rsi: number): SymbolMetrics => ({
  rsi,
  fromHighPercent: -1,
  volumeRatio: 1,
  level: null,
  changePercent: 0,
  vsSma50Percent: 0,
  vsSma200Percent: 0,
})

test('Should ask again soon while the server is still loading histories and then only now and then', async () => {
  const answers: WatchMetricsAnswer[] = [
    { metrics: { KO: metrics(50) }, pending: 1 },
    { metrics: { KO: metrics(50), PEP: metrics(60) }, pending: 0 },
  ]
  const asked: string[] = []
  const fetchMetrics = async (symbols: string[], withLevel: boolean) => {
    asked.push(`${symbols.join(',')}${withLevel ? ' with level' : ''}`)
    return answers[Math.min(asked.length - 1, answers.length - 1)]
  }
  const { result } = renderHook(() => useWatchMetrics(['KO', 'PEP'], { enabled: true, withLevel: true }, fetchMetrics, { soon: 5, later: 300 }))
  await waitFor(() => expect(Object.keys(result.current.metrics)).toEqual(['KO', 'PEP']))
  expect(result.current.loaded).toBe(true)
  expect(asked).toEqual(['KO,PEP with level', 'KO,PEP with level'])
  await waitFor(() => expect(asked).toHaveLength(3))
})

test('Should ask nothing while no column needs it or without symbols', async () => {
  const asked: string[][] = []
  const fetchMetrics = async (symbols: string[]) => {
    asked.push(symbols)
    return { metrics: {}, pending: 0 }
  }
  renderHook(() => useWatchMetrics(['KO'], { enabled: false, withLevel: false }, fetchMetrics, { soon: 5, later: 5 }))
  renderHook(() => useWatchMetrics([], { enabled: true, withLevel: false }, fetchMetrics, { soon: 5, later: 5 }))
  await new Promise((done) => setTimeout(done, 20))
  expect(asked).toEqual([])
})

test('Should say when the symbols come from every list, so the server refreshes them less often', async () => {
  const asked: boolean[] = []
  const fetchMetrics = async (_symbols: string[], _withLevel: boolean, everyList?: boolean) => {
    asked.push(everyList === true)
    return { metrics: {}, pending: 0 }
  }
  renderHook(() => useWatchMetrics(['KO'], { enabled: true, withLevel: false, everyList: true }, fetchMetrics, { soon: 5, later: 300 }))
  await waitFor(() => expect(asked).toEqual([true]))
})

test('Should be ready only once an answer for what is asked now has nothing pending', async () => {
  const replies: ((answer: WatchMetricsAnswer) => void)[] = []
  const fetchMetrics = () => new Promise<WatchMetricsAnswer>((resolve) => replies.push(resolve))
  const { result, rerender } = renderHook(({ symbols }) => useWatchMetrics(symbols, { enabled: true, withLevel: false }, fetchMetrics, { soon: 5, later: 300 }), {
    initialProps: { symbols: ['KO'] },
  })
  await act(async () => replies[0]({ metrics: {}, pending: 1 }))
  expect(result.current.loaded).toBe(false)
  await waitFor(() => expect(replies).toHaveLength(2))
  await act(async () => replies[1]({ metrics: { KO: metrics(50) }, pending: 0 }))
  expect(result.current.loaded).toBe(true)
  rerender({ symbols: ['PEP'] })
  expect(result.current.metrics).toEqual({})
  expect(result.current.loaded).toBe(false)
  await waitFor(() => expect(replies).toHaveLength(3))
  await act(async () => replies[2]({ metrics: { PEP: metrics(60) }, pending: 0 }))
  expect(result.current.metrics.PEP).toBeTruthy()
  expect(result.current.loaded).toBe(true)
})

test('Should stay ready while the server refreshes histories it already had', async () => {
  const answers: WatchMetricsAnswer[] = [
    { metrics: { KO: metrics(50) }, pending: 0 },
    { metrics: { KO: metrics(55) }, pending: 1 },
  ]
  let asked = 0
  const fetchMetrics = async () => answers[Math.min(asked++, answers.length - 1)]
  const { result } = renderHook(() => useWatchMetrics(['KO'], { enabled: true, withLevel: false }, fetchMetrics, { soon: 300, later: 5 }))
  await waitFor(() => expect(result.current.metrics.KO?.rsi).toBe(55))
  expect(result.current.loaded).toBe(true)
})
