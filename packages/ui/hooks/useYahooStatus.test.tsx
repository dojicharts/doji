import { renderHook, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { YahooStatus } from '../../shared/backupSources'
import { useYahooStatus } from './useYahooStatus'

const ANSWERING: YahooStatus = { answering: true, backup: false }
const FAILING: YahooStatus = { answering: false, backup: true }

test('Should ask whether Yahoo answers and ask again now and then', async () => {
  let status = ANSWERING
  let asked = 0
  const fetchStatus = async () => {
    asked += 1
    return status
  }
  const { result } = renderHook(() => useYahooStatus(fetchStatus, 20))
  expect(result.current).toBeNull()
  await waitFor(() => expect(result.current).toEqual(ANSWERING))
  status = FAILING
  await waitFor(() => expect(result.current).toEqual(FAILING))
  expect(asked).toBeGreaterThan(1)
})

test('Should keep the last answer when doji cannot be reached', async () => {
  let reachable = true
  const fetchStatus = async () => {
    if (!reachable) throw new Error('unavailable')
    return FAILING
  }
  const { result } = renderHook(() => useYahooStatus(fetchStatus, 20))
  await waitFor(() => expect(result.current).toEqual(FAILING))
  reachable = false
  await new Promise((done) => setTimeout(done, 100))
  expect(result.current).toEqual(FAILING)
})

test('Should not ask again while a look is unanswered', async () => {
  let asked = 0
  const fetchStatus = () => {
    asked += 1
    return new Promise<YahooStatus>(() => undefined)
  }
  renderHook(() => useYahooStatus(fetchStatus, 10))
  await new Promise((done) => setTimeout(done, 100))
  expect(asked).toBe(1)
})
