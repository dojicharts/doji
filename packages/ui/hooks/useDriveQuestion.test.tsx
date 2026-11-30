import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { GoogleStatus } from '../api/client'
import { shownNotice, useDriveQuestion } from './useDriveQuestion'

const NOTICE = 'Google Drive differs. Choose in Settings.'

const mount = (initial: GoogleStatus['sync']) => {
  vi.useFakeTimers()
  const box = { sync: initial }
  const api = { status: vi.fn(async () => ({ sync: box.sync }) as GoogleStatus) }
  const view = renderHook(({ replaced }) => useDriveQuestion(replaced, undefined, api), { initialProps: { replaced: 1 } })
  const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))
  return { ...view, api, box, wait }
}

const show = (state: DocumentVisibilityState) => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('Should say nothing while Google Drive asks nothing, looking once a minute', async () => {
  const { result, api, wait } = mount('idle')
  await wait(0)
  expect(result.current.notice).toBeNull()
  await wait(59_999)
  expect(api.status).toHaveBeenCalledTimes(1)
  await wait(1)
  expect(api.status).toHaveBeenCalledTimes(2)
})

test('Should announce the question of Google Drive, and look every ten seconds until it is answered', async () => {
  const { result, api, box, wait } = mount('choose')
  await wait(0)
  expect(result.current.notice).toBe(NOTICE)
  const asked = api.status.mock.calls.length
  await wait(10_000)
  expect(api.status).toHaveBeenCalledTimes(asked + 1)
  box.sync = 'idle'
  await wait(10_000)
  expect(result.current.notice).toBeNull()
})

test('Should look again as soon as the settings are reloaded', async () => {
  const { result, box, rerender, wait } = mount('idle')
  await wait(0)
  box.sync = 'choose'
  rerender({ replaced: 2 })
  await wait(0)
  expect(result.current.notice).toBe(NOTICE)
})

test('Should not look while the page is hidden', async () => {
  const { api, wait } = mount('idle')
  await wait(0)
  show('hidden')
  await wait(180_000)
  expect(api.status).toHaveBeenCalledTimes(1)
  show('visible')
  await wait(60_000)
  expect(api.status).toHaveBeenCalledTimes(2)
})

test('Should keep what it knew when it cannot ask, and stop once closed', async () => {
  const { result, api, wait, unmount } = mount('choose')
  await wait(0)
  api.status.mockRejectedValue(new Error('no server'))
  await wait(10_000)
  expect(result.current.notice).toBe(NOTICE)
  unmount()
  const asked = api.status.mock.calls.length
  await wait(60_000)
  expect(api.status).toHaveBeenCalledTimes(asked)
})

test('Should drop the notice as soon as it is told the question is answered, and raise it when told of one', async () => {
  const { result, box, wait } = mount('choose')
  await wait(0)
  expect(result.current.asking).toBe(true)
  box.sync = 'idle'
  await act(async () => result.current.told({ sync: 'idle' } as GoogleStatus))
  expect([result.current.asking, result.current.notice]).toEqual([false, null])
  box.sync = 'choose'
  await act(async () => result.current.told({ sync: 'choose' } as GoogleStatus))
  expect([result.current.asking, result.current.notice]).toEqual([true, NOTICE])
})

test.each<[string, Parameters<typeof shownNotice>, string | null]>([
  ['a change not saved before the question', ['unsaved', true, 'question', 'other'], 'unsaved'],
  ['the question before a notice that only informs', ['informs', false, 'question', 'other'], 'question'],
  ['a notice that informs before anything else', ['informs', false, null, 'other'], 'informs'],
  ['the question before anything else', [null, false, 'question', 'other'], 'question'],
  ['anything else there is to tell', [null, false, null, 'other'], 'other'],
  ['nothing', [null, false, null, null], null],
])('Should show %s', (_name, notices, shown) => {
  expect(shownNotice(...notices)).toBe(shown)
})

test('Should tell of each question once, as it comes up', async () => {
  vi.useFakeTimers()
  const box = { sync: 'idle' as GoogleStatus['sync'] }
  const api = { status: async () => ({ sync: box.sync }) as GoogleStatus }
  const onAsking = vi.fn()
  renderHook(() => useDriveQuestion(1, onAsking, api))
  const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))
  await wait(0)
  expect(onAsking).not.toHaveBeenCalled()
  box.sync = 'choose'
  await wait(60_000)
  await wait(30_000)
  expect(onAsking).toHaveBeenCalledTimes(1)
})
