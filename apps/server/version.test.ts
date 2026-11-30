import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

const ROOT = resolve(import.meta.dirname, '../..')
const NUMBER = String.raw`(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)`
const VERSION = new RegExp(`^${NUMBER}$`)
const RELEASE = new RegExp(String.raw`^${NUMBER} \((?<date>\d{2}/\d{2}/\d{4})\)$`)
const UNRELEASED = 'Sin publicar'

const hasNumberAndDate = (heading: string): boolean => {
  const date = RELEASE.exec(heading)?.groups?.date
  if (!date) return false
  const [day, month, year] = date.split('/').map(Number)
  const read = new Date(Date.UTC(year, month - 1, day))
  return read.getUTCDate() === day && read.getUTCMonth() === month - 1
}

const numbersOf = (heading: string): number[] => heading.split(' ')[0].split('.').map(Number)

const isNewer = (heading: string, than: string): boolean => {
  const others = numbersOf(than)
  const gap = numbersOf(heading).map((number, index) => number - others[index]).find((difference) => difference !== 0)
  return gap !== undefined && gap > 0
}

const jsonOf = async <T>(file: string): Promise<T> => JSON.parse(await readFile(resolve(ROOT, file), 'utf8')) as T

const packageVersion = async (): Promise<string> => (await jsonOf<{ version: string }>('package.json')).version

const releaseHeadings = async (): Promise<string[]> => {
  const changelog = await readFile(resolve(ROOT, 'CHANGELOG.md'), 'utf8')
  const headings = [...changelog.matchAll(/^## (.+)$/gm)].map((match) => match[1])
  return headings[0] === UNRELEASED ? headings.slice(1) : headings
}

test('Should number the version with three numbers', async () => {
  expect(await packageVersion()).toMatch(VERSION)
})

test('Should give the lock file the version in package.json', async () => {
  const lock = await jsonOf<{ version: string; packages: Record<string, { version: string }> }>('package-lock.json')
  const version = await packageVersion()
  expect([lock.version, lock.packages[''].version]).toEqual([version, version])
})

test('Should leave the version to the package.json at the root', async () => {
  const lock = await jsonOf<{ packages: Record<string, unknown> }>('package-lock.json')
  const parts = Object.keys(lock.packages).filter((path) => /^(apps|packages)\/[^/]+$/.test(path))
  expect(parts.length).toBeGreaterThan(0)
  const versions = await Promise.all(parts.map(async (part) => (await jsonOf<{ version?: string }>(`${part}/package.json`)).version))
  expect(versions).toEqual(parts.map(() => undefined))
})

test('Should give every version in the changelog its number and its date', async () => {
  const headings = await releaseHeadings()
  expect(headings.length).toBeGreaterThan(0)
  expect(headings.filter((heading) => !hasNumberAndDate(heading))).toEqual([])
})

test('Should list each version in the changelog once, the newest first', async () => {
  const headings = await releaseHeadings()
  expect(headings.slice(1).filter((below, index) => !isNewer(headings[index], below))).toEqual([])
})

test('Should have the version in package.json as the newest one in the changelog', async () => {
  const [newest] = await releaseHeadings()
  expect(newest?.split(' ')[0]).toBe(await packageVersion())
})
