import { renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { useAlerts } from './useAlerts'
import { useQuotes } from './useQuotes'

afterEach(() => {
  vi.unstubAllGlobals()
})

test('Should keep one connection for the prices of the list, those of the ticker and the alerts', async () => {
  const connected = new Set<object>()
  class FakeEventSource {
    static CONNECTING = 0
    static OPEN = 1
    static CLOSED = 2
    readyState = 0
    constructor() {
      connected.add(this)
    }
    addEventListener() {}
    close() {
      connected.delete(this)
    }
  }
  vi.stubGlobal('EventSource', FakeEventSource)
  const quotes = async () => []
  renderHook(() => {
    useQuotes(['AAPL', 'KO'], quotes)
    useQuotes(['^GSPC'], quotes)
    useAlerts()
  })
  await Promise.resolve()
  expect(connected.size).toBe(1)
})
