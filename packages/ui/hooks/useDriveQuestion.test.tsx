import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { translator } from '../../shared/i18n/translate'
import { DojiProvider } from '../api/DojiContext'
import type { GoogleStatus } from '../api/client'
import { createHttpClient } from '../api/httpClient'
import { type Message, said } from '../i18n/message'
import { shownNotice, useDriveQuestion } from './useDriveQuestion'

const NOTICE = 'Google Drive differs. Choose in Settings.'
const noticeText = (message: Message | null): string | null => said(translator('en'), message)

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
  expect(noticeText(result.current.notice)).toBeNull()
  await wait(59_999)
  expect(api.status).toHaveBeenCalledTimes(1)
  await wait(1)
  expect(api.status).toHaveBeenCalledTimes(2)
})

test('Should announce the question of Google Drive, and look every ten seconds until it is answered', async () => {
  const { result, api, box, wait } = mount('choose')
  await wait(0)
  expect(noticeText(result.current.notice)).toBe(NOTICE)
  const asked = api.status.mock.calls.length
  await wait(10_000)
  expect(api.status).toHaveBeenCalledTimes(asked + 1)
  box.sync = 'idle'
  await wait(10_000)
  expect(noticeText(result.current.notice)).toBeNull()
})

test('Should look again as soon as the settings are reloaded', async () => {
  const { result, box, rerender, wait } = mount('idle')
  await wait(0)
  box.sync = 'choose'
  rerender({ replaced: 2 })
  await wait(0)
  expect(noticeText(result.current.notice)).toBe(NOTICE)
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
  expect(noticeText(result.current.notice)).toBe(NOTICE)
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
  expect([result.current.asking, noticeText(result.current.notice)]).toEqual([false, null])
  box.sync = 'choose'
  await act(async () => result.current.told({ sync: 'choose' } as GoogleStatus))
  expect([result.current.asking, noticeText(result.current.notice)]).toEqual([true, NOTICE])
})

test.each<[string, Partial<GoogleStatus>]>([
  ['settings are on their way to or from Drive', { sync: 'syncing' }],
  ['a return from Google is being dealt with', { sync: 'waiting', signInUrl: null }],
])('Should tell of the question within a second of it, while %s', async (_name, working) => {
  vi.useFakeTimers()
  const box = { status: { signInUrl: null, ...working } as GoogleStatus }
  const api = { status: vi.fn(async () => box.status) }
  const { result } = renderHook(() => useDriveQuestion(1, undefined, api))
  const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))
  await wait(0)
  const asked = api.status.mock.calls.length
  await wait(999)
  expect(api.status).toHaveBeenCalledTimes(asked)
  await wait(1)
  expect(api.status).toHaveBeenCalledTimes(asked + 1)
  // The first look at Drive ends in the question.
  box.status = { sync: 'choose', signInUrl: null } as GoogleStatus
  await wait(1_000)
  expect(noticeText(result.current.notice)).toBe(NOTICE)
})

test('Should not look again while a look is still unanswered, however often it looks', async () => {
  vi.useFakeTimers()
  const working = { sync: 'syncing', signInUrl: null } as GoogleStatus
  let answer: (status: GoogleStatus) => void = () => undefined
  const api = { status: vi.fn(() => new Promise<GoogleStatus>((done) => (answer = done))) }
  api.status.mockResolvedValueOnce(working)
  const { result } = renderHook(() => useDriveQuestion(1, undefined, api))
  const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))
  await wait(0)
  const asked = api.status.mock.calls.length
  // A second at a time: React takes in what an answer changes between one and the next.
  for (let second = 0; second < 10; second += 1) await wait(1_000)
  expect(api.status).toHaveBeenCalledTimes(asked)
  await act(async () => answer(working))
  await wait(1_000)
  expect(api.status).toHaveBeenCalledTimes(asked + 1)
  await act(async () => answer({ sync: 'choose', signInUrl: null } as GoogleStatus))
  expect(noticeText(result.current.notice)).toBe(NOTICE)
})

test('Should go back to looking once a minute once doji is done with Drive', async () => {
  const { api, box, wait } = mount('syncing')
  await wait(0)
  box.sync = 'idle'
  await wait(1_000)
  const asked = api.status.mock.calls.length
  await wait(59_999)
  expect(api.status).toHaveBeenCalledTimes(asked)
  await wait(1)
  expect(api.status).toHaveBeenCalledTimes(asked + 1)
})

test('Should keep to its slow pace while a sign-in waits for the person', async () => {
  vi.useFakeTimers()
  // Ten minutes may pass with the Google page unfinished.
  const api = { status: vi.fn(async () => ({ sync: 'waiting', signInUrl: 'https://accounts.example/sign-in' }) as GoogleStatus) }
  renderHook(() => useDriveQuestion(1, undefined, api))
  const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))
  await wait(0)
  await wait(59_999)
  expect(api.status).toHaveBeenCalledTimes(1)
})

test('Should look every second when Settings tells it that doji is at work with Drive', async () => {
  const { result, api, box, wait } = mount('idle')
  await wait(0)
  box.sync = 'syncing'
  await act(async () => result.current.told({ sync: 'syncing', signInUrl: null } as GoogleStatus))
  const asked = api.status.mock.calls.length
  await wait(1_000)
  expect(api.status).toHaveBeenCalledTimes(asked + 1)
})

const msg = (key: string): Message => ({ key: key as Message['key'] })

test.each<[string, [string | null, boolean, string | null, string | null], string | null]>([
  ['a change not saved before the question', ['unsaved', true, 'question', 'other'], 'unsaved'],
  ['the question before a notice that only informs', ['informs', false, 'question', 'other'], 'question'],
  ['a notice that informs before anything else', ['informs', false, null, 'other'], 'informs'],
  ['the question before anything else', [null, false, 'question', 'other'], 'question'],
  ['anything else there is to tell', [null, false, null, 'other'], 'other'],
  ['nothing', [null, false, null, null], null],
])('Should show %s', (_name, notices, shown) => {
  const [notice, unsaved, question, other] = notices
  const asMessage = (text: string | null): Message | null => (text === null ? null : msg(text))
  expect(shownNotice(asMessage(notice), unsaved, asMessage(question), asMessage(other))?.key ?? null).toBe(shown)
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

test.each<GoogleStatus['sync']>(['offline', 'failed'])('Should look every ten seconds while Drive is %s, and slow down once it is not', async (sync) => {
  const { api, box, wait } = mount(sync)
  await wait(0)
  const asked = api.status.mock.calls.length
  await wait(9_999)
  expect(api.status).toHaveBeenCalledTimes(asked)
  await wait(1)
  expect(api.status).toHaveBeenCalledTimes(asked + 1)
  box.sync = 'idle'
  await wait(10_000)
  const after = api.status.mock.calls.length
  await wait(59_999)
  expect(api.status).toHaveBeenCalledTimes(after)
})

test('Should hand over the last status it knows, the same one while nothing changes', async () => {
  const { result, box, wait } = mount('idle')
  expect(result.current.status).toBeNull()
  await wait(0)
  const first = result.current.status
  expect(first).toEqual({ sync: 'idle' })
  await wait(60_000)
  expect(result.current.status).toBe(first)
  box.sync = 'offline'
  await wait(60_000)
  expect(result.current.status).toEqual({ sync: 'offline' })
  box.sync = 'syncing'
  await act(async () => result.current.told({ sync: 'syncing', signInUrl: null } as GoogleStatus))
  expect(result.current.status?.sync).toBe('syncing')
})

test('Should look at Google Drive again when the app hears of a return from Google', async () => {
  vi.useFakeTimers()
  const hears = new Set<() => void>()
  const desktop = {
    startAtLogin: { get: async () => false, set: async () => false },
    menuTexts: async () => undefined,
    onGoogleReturn: (hear: () => void) => {
      hears.add(hear)
      return () => hears.delete(hear)
    },
  }
  const wrapper = ({ children }: { children: ReactNode }) => <DojiProvider value={{ ...createHttpClient(), desktop }}>{children}</DojiProvider>
  const box = { sync: 'signedOut' as GoogleStatus['sync'] }
  const api = { status: vi.fn(async () => ({ sync: box.sync }) as GoogleStatus) }
  const { result, unmount } = renderHook(() => useDriveQuestion(1, undefined, api), { wrapper })
  await act(async () => vi.advanceTimersByTimeAsync(0))
  expect(result.current.status?.sync).toBe('signedOut')
  box.sync = 'idle'
  await act(async () => hears.forEach((hear) => hear()))
  expect(api.status).toHaveBeenCalledTimes(2)
  expect(result.current.status?.sync).toBe('idle')
  unmount()
  expect(hears.size).toBe(0)
})
