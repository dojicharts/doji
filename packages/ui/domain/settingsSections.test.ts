import { expect, test } from 'vitest'
import { SETTINGS_SECTIONS, readSection } from './settingsSections'

test('Should list the five sections in the order they are shown', () => {
  expect([...SETTINGS_SECTIONS]).toEqual(['general', 'data', 'alerts', 'accounts', 'config'])
})

test('Should read back every section that can be kept', () => {
  for (const section of SETTINGS_SECTIONS) expect(readSection(section)).toBe(section)
})

test('Should fall back to General for nothing or for what is not a section', () => {
  expect(readSection(null)).toBe('general')
  expect(readSection('')).toBe('general')
  expect(readSection('Data')).toBe('general')
  expect(readSection('{"open":"data"}')).toBe('general')
})
