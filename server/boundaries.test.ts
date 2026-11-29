import { readFile, readdir } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { expect, test } from 'vitest'

const ROOT = resolve(import.meta.dirname, '..')

const sourcesIn = async (folder: string): Promise<string[]> => {
  const entries = await readdir(join(ROOT, folder), { withFileTypes: true, recursive: true })
  return entries
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
}

const importersOf = async (folder: string, target: RegExp): Promise<string[]> => {
  const files = await sourcesIn(folder)
  const texts = await Promise.all(files.map((file) => readFile(file, 'utf8')))
  return files.filter((_, index) => target.test(texts[index])).map((file) => relative(ROOT, file))
}

// Every way a source names another module: "from", a bare import, import() as a value or a type, require() and a
// reference directive. A keyword right after a quote or a dot is a text or a property.
const SPECIFIER = /(?:(?<!['"`.])\b(?:from\s*|import\s*\(\s*|import\s+|require\s*\(\s*)|<reference\s+(?:types|path)=)(['"`])([^'"`\n]+)\1/g

const specifiersIn = (source: string): string[] => [...source.matchAll(SPECIFIER)].map((match) => match[2])

const isWithin = (path: string, folder: string): boolean => path.startsWith(join(ROOT, folder) + sep)

// What the sources of a folder, tests aside, import from anywhere but the folders allowed: Node, a package or another
// part of doji.
const straysOf = async (folder: string, allowed: string[]): Promise<string[]> => {
  const files = (await sourcesIn(folder)).filter((file) => !/\.test\.tsx?$/.test(file))
  const strays = await Promise.all(
    files.map(async (file) =>
      specifiersIn(await readFile(file, 'utf8'))
        .filter((name) => !name.startsWith('.') || !allowed.some((inside) => isWithin(resolve(dirname(file), name), inside)))
        .map((name) => `${relative(ROOT, file)} imports ${name}`),
    ),
  )
  return strays.flat()
}

test('Should keep the server free of imports from the app code', async () => {
  expect(await importersOf('server', /from '(\.\.\/)+src\//)).toEqual([])
})

test('Should keep the shared code free of imports from the app and the server', async () => {
  expect(await importersOf('shared', /from '(\.\.\/)+(src|server)\//)).toEqual([])
})

test('Should keep the program for AI apps talking to doji only through its API', async () => {
  expect(await importersOf('mcp', /from '(\.\.\/)+(server|packages\/core)\//)).toEqual([])
})

test('Should keep the app free of imports from the program for AI apps', async () => {
  expect(await importersOf('src', /from '(\.\.\/)+mcp\//)).toEqual([])
})

test('Should keep the core free of Node, of packages and of the rest of doji but the shared code', async () => {
  expect((await sourcesIn('packages/core')).length).toBeGreaterThan(0)
  expect(await straysOf('packages/core', ['packages/core', 'shared'])).toEqual([])
})

test('Should keep the shared code to itself', async () => {
  expect(await straysOf('shared', ['shared'])).toEqual([])
})

test('Should find every module a source names, however it names it', () => {
  const source = [
    "import a from 'node:fs'",
    'import {\n  b,\n  c,\n} from "fs"',
    "import type { D } from './d'",
    "export * from '../e'",
    "export type { F } from 'f'",
    "import 'g'",
    "const h = await import('node:path')",
    "type I = typeof import('i')",
    "let j: import( 'j' ).J",
    "const k = require('k')",
    'const l = await import(`l`)',
    '/// <reference types="node" />',
    "const none = Array.from('abc')",
    "const words = ['from', 'import', 'require']",
  ].join('\n')
  expect(specifiersIn(source)).toEqual(['node:fs', 'fs', './d', '../e', 'f', 'g', 'node:path', 'i', 'j', 'k', 'l', 'node'])
})
