import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { usePanelTabs } from './usePanelTabs'

const KEY = 'doji.panels'

const mount = () => renderHook(() => usePanelTabs())

beforeEach(() => {
  localStorage.clear()
})

test('Should start folded when nothing is stored', () => {
  const { result } = mount()
  expect(result.current.open).toBeNull()
  expect(result.current.heightOf('news')).toBeUndefined()
})

test('Should open one tab at a time and fold the open one', () => {
  const { result } = mount()
  act(() => result.current.toggle('company'))
  expect(result.current.open).toBe('company')
  act(() => result.current.toggle('news'))
  expect(result.current.open).toBe('news')
  act(() => result.current.toggle('news'))
  expect(result.current.open).toBeNull()
})

test('Should remember the open tab and a height in this browser and read them back after a remount', () => {
  const first = mount()
  act(() => first.result.current.toggle('notes'))
  act(() => first.result.current.setHeight('notes', 220))
  expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toEqual({ open: 'notes', heights: { notes: 220 } })
  first.unmount()
  const second = mount()
  expect(second.result.current.open).toBe('notes')
  expect(second.result.current.heightOf('notes')).toBe(220)
  expect(second.result.current.heightOf('news')).toBeUndefined()
})

test('Should keep one height for each tab', () => {
  const { result } = mount()
  act(() => result.current.setHeight('news', 300))
  act(() => result.current.setHeight('notes', 120))
  expect(result.current.heightOf('news')).toBe(300)
  expect(result.current.heightOf('notes')).toBe(120)
})

test('Should forget everything on folding twice when no height remains', () => {
  const { result } = mount()
  act(() => result.current.toggle('news'))
  expect(localStorage.getItem(KEY)).not.toBeNull()
  act(() => result.current.toggle('news'))
  expect(localStorage.getItem(KEY)).toBeNull()
})

test('Should start folded when what is stored is damaged', () => {
  localStorage.setItem(KEY, '{broken')
  expect(mount().result.current.open).toBeNull()
})

test('Should keep working for this tab when the browser refuses to store', () => {
  const refuse = () => {
    throw new Error('blocked')
  }
  const storage = { getItem: refuse, setItem: refuse, removeItem: refuse }
  const { result } = renderHook(() => usePanelTabs(storage))
  expect(result.current.open).toBeNull()
  act(() => result.current.toggle('position'))
  act(() => result.current.setHeight('position', 150))
  expect(result.current.open).toBe('position')
  expect(result.current.heightOf('position')).toBe(150)
  act(() => result.current.toggle('position'))
  expect(result.current.open).toBeNull()
})
