import { act, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { beforeEach, expect, test } from 'vitest'
import type { GoogleStatus } from '../api/client'
import type { DriveReload } from '../state/useAppState'
import { useDriveNews } from './useDriveNews'

const KEY = 'doji.driveNews'
const AT = '2026-11-27T14:32:00.000Z'

const status = (over: Partial<GoogleStatus> = {}): GoogleStatus => ({
  configured: true,
  email: 'ana@example.com',
  sync: 'idle',
  signInUrl: null,
  lastSyncAt: null,
  choice: null,
  replacedRev: 5,
  replaced: 'copy',
  replacedAt: AT,
  otherDoji: null,
  ...over,
})
const BEFORE = status({ replacedRev: null, replaced: null, replacedAt: null })
const reload = (over: Partial<DriveReload> = {}): DriveReload => ({ rev: 5, refused: false, live: true, seq: 1, ...over })
const NEWS = { rev: 5, how: 'copy', refused: false, at: AT }

type Props = { status: GoogleStatus | null; reload: DriveReload | null }

const mount = (initial: Props = { status: BEFORE, reload: null }) =>
  renderHook((props: Props) => useDriveNews(props.status, props.reload), { initialProps: initial, wrapper: StrictMode })

beforeEach(() => {
  localStorage.clear()
})

test('Should have no news while Drive has changed nothing', () => {
  const { result } = mount()
  expect([result.current.news, result.current.toast]).toEqual([null, false])
})

test.each([true, false])('Should make news of a reload, with a toast only when live: %s', (live) => {
  const { result, rerender } = mount()
  rerender({ status: status(), reload: reload({ live }) })
  expect(result.current.news).toEqual(NEWS)
  expect(result.current.toast).toBe(live)
  expect(JSON.parse(localStorage.getItem(KEY) as string)).toEqual({ rev: 5, refused: false })
})

test('Should wait to know what Drive did before telling of it', () => {
  const { result, rerender } = mount()
  // The report comes before the status is looked at again.
  rerender({ status: BEFORE, reload: reload() })
  expect(result.current.news).toBeNull()
  rerender({ status: status({ replaced: 'merge' }), reload: reload() })
  expect(result.current.news).toEqual({ ...NEWS, how: 'merge' })
  expect(result.current.toast).toBe(true)
})

test('Should keep what it knows of the news while Drive replaces something newer', () => {
  const view = mount()
  view.rerender({ status: status({ replaced: 'merge' }), reload: reload() })
  view.rerender({ status: status({ replacedRev: 9, replaced: 'copy', replacedAt: null }), reload: reload() })
  expect(view.result.current.news).toEqual({ ...NEWS, how: 'merge' })
})

test('Should still have the news after the page is loaded again, with no toast', () => {
  const first = mount()
  first.rerender({ status: status(), reload: reload({ refused: true }) })
  first.unmount()
  const again = mount({ status: null, reload: null })
  expect(again.result.current.news).toBeNull()
  again.rerender({ status: status(), reload: null })
  expect(again.result.current.news).toEqual({ ...NEWS, refused: true })
  expect(again.result.current.toast).toBe(false)
})

test('Should not forget that a change was lost when the same change of Drive is reported again', () => {
  localStorage.setItem(KEY, JSON.stringify({ rev: 5, refused: true }))
  const { result, rerender } = mount({ status: null, reload: null })
  rerender({ status: status(), reload: reload() })
  expect(result.current.news?.refused).toBe(true)
})

test.each([
  ['signed out', status({ sync: 'signedOut', email: null, replacedRev: null, replaced: null })],
  ['told of no replacement', BEFORE],
])('Should drop the news once %s', (_name, later) => {
  const { result, rerender } = mount()
  rerender({ status: status(), reload: reload() })
  const kept = result.current
  expect(kept.news).not.toBeNull()
  rerender({ status: { ...later }, reload: reload() })
  expect(result.current.news).toBeNull()
  expect(localStorage.getItem(KEY)).toBeNull()
})

test('Should forget the news once seen, and tell of a later one', () => {
  const { result, rerender } = mount()
  rerender({ status: status(), reload: reload() })
  act(() => result.current.seen())
  expect([result.current.news, result.current.toast]).toEqual([null, false])
  expect(localStorage.getItem(KEY)).toBeNull()
  // The same change of Drive again, as another save refused over it, is another report.
  rerender({ status: status(), reload: reload({ refused: true, seq: 2 }) })
  expect(result.current.news).toEqual({ ...NEWS, refused: true })
})

test('Should forget the news seen in another tab', () => {
  const { result, rerender } = mount()
  rerender({ status: status(), reload: reload() })
  act(() => {
    localStorage.removeItem(KEY)
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: null }))
  })
  expect(result.current.news).toBeNull()
})

test('Should tell of news where the browser keeps nothing', () => {
  localStorage.setItem(KEY, 'not json')
  const { result, rerender } = mount()
  rerender({ status: status(), reload: reload() })
  expect(result.current.news).toEqual(NEWS)
})
