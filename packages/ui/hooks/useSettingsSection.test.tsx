import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { useSettingsSection } from './useSettingsSection'

const KEY = 'doji.settingsSection'

beforeEach(() => {
  localStorage.clear()
})

test('Should start on General when nothing is stored', () => {
  expect(renderHook(() => useSettingsSection()).result.current.section).toBe('general')
})

test('Should read back the section that was kept', () => {
  localStorage.setItem(KEY, 'alerts')
  expect(renderHook(() => useSettingsSection()).result.current.section).toBe('alerts')
})

test('Should ignore a stored value that is not a section', () => {
  localStorage.setItem(KEY, 'nonsense')
  expect(renderHook(() => useSettingsSection()).result.current.section).toBe('general')
})

test('Should keep the section it changes to and find it after a remount', () => {
  const first = renderHook(() => useSettingsSection())
  act(() => first.result.current.setSection('data'))
  expect(first.result.current.section).toBe('data')
  expect(localStorage.getItem(KEY)).toBe('data')
  first.unmount()
  expect(renderHook(() => useSettingsSection()).result.current.section).toBe('data')
})

test('Should still change the section where the browser keeps nothing', () => {
  const broken = {
    getItem: () => {
      throw new Error('blocked')
    },
    setItem: () => {
      throw new Error('blocked')
    },
  }
  const { result } = renderHook(() => useSettingsSection(broken))
  expect(result.current.section).toBe('general')
  act(() => result.current.setSection('config'))
  expect(result.current.section).toBe('config')
})
