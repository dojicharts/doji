import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

const ROOT = resolve(import.meta.dirname, '../..')
const SRC_TAURI = resolve(import.meta.dirname, 'src-tauri')

const jsonOf = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, 'utf8')) as T

const minorOf = (version: string): string => version.split('.').slice(0, 2).join('.')

const cratesIn = (lock: string): Map<string, string> =>
  new Map([...lock.matchAll(/\[\[package\]\]\nname = "([^"]+)"\nversion = "([^"]+)"/g)].map((found) => [found[1], found[2]]))

const PAIRS = [
  ['@tauri-apps/api', 'tauri'],
  ['@tauri-apps/plugin-http', 'tauri-plugin-http'],
  ['@tauri-apps/plugin-websocket', 'tauri-plugin-websocket'],
]

test('Should take the version of the app from the package.json at the root', async () => {
  const config = await jsonOf<{ version: string }>(resolve(SRC_TAURI, 'tauri.conf.json'))
  expect(resolve(SRC_TAURI, config.version)).toBe(resolve(ROOT, 'package.json'))
  expect(await jsonOf<{ version: string }>(resolve(SRC_TAURI, config.version))).toHaveProperty('version')
})

test('Should leave no version in Cargo.toml', async () => {
  const manifest = await readFile(resolve(SRC_TAURI, 'Cargo.toml'), 'utf8')
  expect(manifest).toContain('[package]')
  expect(manifest.split('\n').filter((line) => /^version\s*=/.test(line))).toEqual([])
})

test('Should keep each Tauri package at the minor version of its crate', async () => {
  const lock = await jsonOf<{ packages: Record<string, { version: string }> }>(resolve(ROOT, 'package-lock.json'))
  const crates = cratesIn(await readFile(resolve(SRC_TAURI, 'Cargo.lock'), 'utf8'))
  const versions = PAIRS.map(([name, crate]) => ({
    name,
    npm: minorOf(lock.packages[`node_modules/${name}`].version),
    crate: minorOf(crates.get(crate) ?? ''),
  }))
  expect(versions.filter(({ crate }) => crate === '')).toEqual([])
  expect(versions.map(({ name, npm }) => [name, npm])).toEqual(versions.map(({ name, crate }) => [name, crate]))
})
