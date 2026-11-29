import { readFile, readdir } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { expect, test } from 'vitest'

const ROOT = resolve(import.meta.dirname, '..')

// Every kind of file that can import another.
const SOURCE = /\.[cm]?[jt]sx?$/
const TEST_SOURCE = /\.test\.[cm]?[jt]sx?$/

const sourcesIn = async (folder: string): Promise<string[]> => {
  const entries = await readdir(join(ROOT, folder), { withFileTypes: true, recursive: true })
  return entries
    .filter((entry) => entry.isFile() && SOURCE.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
}

const importersOf = async (folder: string, target: RegExp): Promise<string[]> => {
  const files = await sourcesIn(folder)
  const texts = await Promise.all(files.map((file) => readFile(file, 'utf8')))
  return files.filter((_, index) => target.test(texts[index])).map((file) => relative(ROOT, file))
}

// Space and comments, which may stand between a keyword and the module it names.
const GAP = String.raw`(?:\s|\/\*(?:[^*]|\*(?!\/))*\*\/|\/\/[^\n]*\n)*`
// A keyword right after a quote or a dot is a text or a property.
const KEYWORD = String.raw`(?<!['"\x60.])\b`
const CALL = String.raw`(?:import|require)${GAP}\(`

// Every way a source names another module: "from", a bare import, import() as a value or a type, require() and a
// reference directive.
const SPECIFIER = new RegExp(
  String.raw`(?:${KEYWORD}(?:${CALL}|from|import)${GAP}|<reference\s[^>]*?\b(?:types|path)\s*=\s*)(['"\x60])([^'"\x60\n]+)\1`,
  'g',
)

// An import() or a require() of anything but one plain text, so that what it names cannot be told.
const COMPUTED = new RegExp(
  String.raw`${KEYWORD}${CALL}(?!${GAP}(['"\x60])(?:(?!\1|\$\{)[^\n])*\1${GAP}[),])`,
  'g',
)

const specifiersIn = (source: string): string[] => [
  ...[...source.matchAll(SPECIFIER)].map((match) => match[2]),
  ...[...source.matchAll(COMPUTED)].map(() => '(computed)'),
]

const isWithin = (path: string, folder: string): boolean => path.startsWith(join(ROOT, folder) + sep)

// What the sources of a folder, tests aside, import from anywhere but the folders allowed: Node, a package or another
// part of doji.
const straysOf = async (folder: string, allowed: string[]): Promise<string[]> => {
  const files = (await sourcesIn(folder)).filter((file) => !TEST_SOURCE.test(file))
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
    "import'm'",
    "export * from'n'",
    "import fs from /* why */ 'o'",
    "import /* why */ 'p'",
    "import/* a * b */'q'",
    "export * from // why\n 'r'",
    "const s = await import(/* @vite-ignore */ 's')",
    "const t = await import(\n  // why\n  't',\n)",
    "const u = require /* why */ ( 'u' )",
    "const v = await import('v', { with: { type: 'json' } })",
    '/// <reference preserve="true" types="w" />',
    "/// <reference path = './x.d.ts' />",
    'const meta = import.meta.url',
  ].join('\n')
  expect(specifiersIn(source)).toEqual([
    ...['node:fs', 'fs', './d', '../e', 'f', 'g', 'node:path', 'i', 'j', 'k', 'l', 'node'],
    ...['m', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'w', './x.d.ts'],
  ])
})

test('Should report an import of a module whose name is worked out while running', () => {
  expect(specifiersIn('await import(name)')).toEqual(['(computed)'])
  expect(specifiersIn('require(name)')).toEqual(['(computed)'])
  expect(specifiersIn('await import(/* why */ name)')).toEqual(['(computed)'])
  expect(specifiersIn("await import(down ? 'a' : 'b')")).toEqual(['(computed)'])
  expect(specifiersIn("await import('./a' + name)")).toEqual(['./a', '(computed)'])
  expect(specifiersIn('await import(`./${name}`)')).toEqual(['./${name}', '(computed)'])
})

test('Should look into every kind of source file', () => {
  const names = ['a.ts', 'a.tsx', 'a.mts', 'a.cts', 'a.js', 'a.jsx', 'a.mjs', 'a.cjs', 'a.d.ts', 'a.json', 'a.md', 'ts']
  expect(names.filter((name) => SOURCE.test(name))).toEqual(names.slice(0, 9))
  expect(['a.test.ts', 'a.test.mts', 'a.test.tsx', 'test.ts', 'a.testing.ts'].filter((name) => TEST_SOURCE.test(name))).toEqual([
    'a.test.ts',
    'a.test.mts',
    'a.test.tsx',
  ])
})
