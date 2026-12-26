import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { built, oneOf, runsAsked } from './args'

it('Should take as runs only a whole number of 1 or more', () => {
  expect(runsAsked('5')).toBe(5)
  for (const text of ['abc', '0', '-1', '2.5', '']) expect(() => runsAsked(text)).toThrow('--runs')
})

it('Should refuse a value that is not one of those the option takes', () => {
  expect(oneOf('profile', 'series', ['full', 'series'])).toBe('series')
  expect(() => oneOf('profile', 'ful', ['full', 'series'])).toThrow('--profile takes full or series, not "ful"')
})

it('Should refuse a folder that does not hold what was built', () => {
  const folder = mkdtempSync(join(tmpdir(), 'doji-args-'))
  try {
    expect(() => built('dist', folder, 'index.html')).toThrow(`--dist: there is no index.html in ${folder}`)
    writeFileSync(join(folder, 'index.html'), '')
    expect(built('dist', folder, 'index.html')).toBe(folder)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
