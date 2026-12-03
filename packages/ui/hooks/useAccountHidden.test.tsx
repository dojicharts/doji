import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { useAccountHidden } from './useAccountHidden'

const KEY = 'doji.accountHidden'

const mount = () => renderHook(() => useAccountHidden())

// What another tab of this doji does to the storage, which the browser tells every other one.
const elsewhere = (key: string, value: string | null) =>
  act(() => {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }))
  })

beforeEach(() => {
  localStorage.clear()
})

test('Should start shown when nothing is stored', () => {
  expect(mount().result.current.hidden).toBe(false)
})

test('Should remember hiding in this browser and read it back after a remount', () => {
  const first = mount()
  act(() => first.result.current.setHidden(true))
  expect(first.result.current.hidden).toBe(true)
  expect(localStorage.getItem(KEY)).toBe('1')
  first.unmount()
  expect(mount().result.current.hidden).toBe(true)
})

test('Should forget it on showing again', () => {
  localStorage.setItem(KEY, '1')
  const { result } = mount()
  act(() => result.current.setHidden(false))
  expect(result.current.hidden).toBe(false)
  expect(localStorage.getItem(KEY)).toBeNull()
})

test('Should follow another tab that hides or shows it', () => {
  const { result } = mount()
  elsewhere(KEY, '1')
  expect(result.current.hidden).toBe(true)
  elsewhere(KEY, null)
  expect(result.current.hidden).toBe(false)
})

test('Should follow another tab that clears the storage', () => {
  localStorage.setItem(KEY, '1')
  const { result } = mount()
  act(() => {
    localStorage.clear()
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
  })
  expect(result.current.hidden).toBe(false)
})

test('Should ignore what another tab stores under other names', () => {
  const { result } = mount()
  act(() => result.current.setHidden(true))
  localStorage.removeItem(KEY)
  elsewhere('doji.seenRev', '4')
  expect(result.current.hidden).toBe(true)
})

test('Should keep working for this tab when the browser refuses to store', () => {
  const refuse = () => {
    throw new Error('blocked')
  }
  const storage = { getItem: refuse, setItem: refuse, removeItem: refuse }
  const { result } = renderHook(() => useAccountHidden(storage))
  expect(result.current.hidden).toBe(false)
  act(() => result.current.setHidden(true))
  expect(result.current.hidden).toBe(true)
  act(() => result.current.setHidden(false))
  expect(result.current.hidden).toBe(false)
})
