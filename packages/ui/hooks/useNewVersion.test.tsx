import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import type { UpdatesApi } from '../api/client'
import { DojiProvider } from '../api/DojiContext'
import { createHttpClient } from '../api/httpClient'
import { useNewVersion } from './useNewVersion'

afterEach(() => {
  vi.restoreAllMocks()
})

const fake = (first: string | null = null) => {
  const box = { version: first }
  const listeners = new Set<() => void>()
  const updates: UpdatesApi = {
    waiting: vi.fn(async () => box.version),
    onWaiting: (hear) => {
      listeners.add(hear)
      hear()
      return () => void listeners.delete(hear)
    },
    restart: vi.fn(async () => undefined),
    texts: async () => undefined,
  }
  const arrive = (version: string) =>
    act(async () => {
      box.version = version
      listeners.forEach((hear) => hear())
    })
  return { box, updates, arrive, listeners }
}

const shown = (updates?: UpdatesApi) => {
  const desktop = updates && { startAtLogin: { get: async () => false, set: async () => false }, menuTexts: async () => undefined, updates }
  const client = { ...createHttpClient(), ...(desktop ? { desktop } : {}) }
  const wrapper = ({ children }: { children: ReactNode }) => <DojiProvider value={client}>{children}</DojiProvider>
  return renderHook(() => useNewVersion(), { wrapper })
}

test('Should have no new version without a desktop app', () => {
  const { result } = shown()
  expect(result.current.version).toBeNull()
})

test('Should give the version that waits, and stop listening when it goes', async () => {
  const { updates, listeners } = fake('0.5.0')
  const { result, unmount } = shown(updates)
  await waitFor(() => expect(result.current.version).toBe('0.5.0'))
  unmount()
  expect(listeners.size).toBe(0)
})

test('Should hear of a version that gets ready while the page is open', async () => {
  const { updates, arrive } = fake()
  const { result } = shown(updates)
  await act(async () => undefined)
  expect(result.current.version).toBeNull()
  await arrive('0.5.0')
  expect(result.current.version).toBe('0.5.0')
})

test('Should drop a version once dismissed, and show a newer one', async () => {
  const { updates, arrive } = fake('0.5.0')
  const { result } = shown(updates)
  await waitFor(() => expect(result.current.version).toBe('0.5.0'))
  act(() => result.current.dismiss())
  expect(result.current.version).toBeNull()
  await arrive('0.5.0')
  expect(result.current.version).toBeNull()
  await arrive('0.6.0')
  expect(result.current.version).toBe('0.6.0')
})

test('Should ask to restart once, while it is under way', async () => {
  const { updates } = fake('0.5.0')
  const { result } = shown(updates)
  await waitFor(() => expect(result.current.version).toBe('0.5.0'))
  act(() => {
    result.current.restart()
    result.current.restart()
  })
  await act(async () => undefined)
  act(() => result.current.restart())
  expect(updates.restart).toHaveBeenCalledTimes(1)
  expect(result.current.restarting).toBe(true)
})

test('Should offer to restart again when the app refuses', async () => {
  const { updates } = fake('0.5.0')
  vi.mocked(updates.restart).mockRejectedValueOnce(new Error('no update is waiting'))
  const { result } = shown(updates)
  await waitFor(() => expect(result.current.version).toBe('0.5.0'))
  await act(async () => result.current.restart())
  expect(result.current.restarting).toBe(false)
  await act(async () => result.current.restart())
  expect(updates.restart).toHaveBeenCalledTimes(2)
})

test('Should ask again when the page is seen again, as a hidden window may have been asleep', async () => {
  const { updates, box } = fake()
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  const { result } = shown(updates)
  await act(async () => undefined)
  box.version = '0.5.0'
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
  expect(result.current.version).toBeNull()
  visibility.mockReturnValue('visible')
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
  expect(result.current.version).toBe('0.5.0')
})
