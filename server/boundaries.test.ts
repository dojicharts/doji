import { readFile, readdir } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { parseSync } from 'vite'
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

type SyntaxNode = { type: string; [key: string]: unknown }

type Name = { type?: string; value?: unknown; expressions?: unknown[]; quasis?: { value: { cooked: string } }[] }

// A reference directive, which the parser leaves among the comments.
const REFERENCE = /^\/\s*<reference\s[^>]*?\b(?:types|path)\s*=\s*(['"])([^'"]+)\1/
const NAMING = ['ImportDeclaration', 'ImportExpression', 'TSImportType', 'ExportAllDeclaration']

const nodesIn = (value: unknown): SyntaxNode[] => {
  if (typeof value !== 'object' || value === null) return []
  const inside = Object.values(value).flatMap(nodesIn)
  return 'type' in value && typeof value.type === 'string' ? [value as SyntaxNode, ...inside] : inside
}

// What a node names another module with, when it names one.
const namedBy = (node: SyntaxNode): unknown[] => {
  if (NAMING.includes(node.type)) return [node.source]
  if (node.type === 'ExportNamedDeclaration') return node.source ? [node.source] : []
  if (node.type === 'TSExternalModuleReference') return [node.expression]
  const callee = node.type === 'CallExpression' ? (node.callee as SyntaxNode) : null
  return callee?.type === 'Identifier' && callee.name === 'require' ? [(node.arguments as unknown[])[0]] : []
}

// The name, when it is written as one plain text. Anything else is worked out while running.
const textOf = (name: unknown): string => {
  const { type, value, expressions, quasis } = (name ?? {}) as Name
  if (type === 'Literal' && typeof value === 'string') return value
  return type === 'TemplateLiteral' && expressions?.length === 0 && quasis ? quasis[0].value.cooked : '(computed)'
}

// Every module a source names: by import or export, import() as a value or a type, require() or a reference directive.
// It is parsed, so that a comment, a text or a method that only reads like one of these does not count.
const specifiersIn = (source: string, file = 'source.ts'): string[] => {
  const { program, comments, errors } = parseSync(file, source)
  // What cannot be parsed could name anything.
  if (errors.length > 0) return ['(unreadable)']
  const referenced = comments.flatMap((comment) => {
    const found = comment.type === 'Line' ? REFERENCE.exec(comment.value) : null
    return found ? [found[2]] : []
  })
  return [...referenced, ...nodesIn(program).flatMap(namedBy).map(textOf)]
}

const isWithin = (path: string, folder: string): boolean => path.startsWith(join(ROOT, folder) + sep)

// What the sources of a folder, tests aside, import from anywhere but the folders allowed: Node, a package or another
// part of doji.
const straysOf = async (folder: string, allowed: string[]): Promise<string[]> => {
  const files = (await sourcesIn(folder)).filter((file) => !TEST_SOURCE.test(file))
  const strays = await Promise.all(
    files.map(async (file) =>
      specifiersIn(await readFile(file, 'utf8'), file)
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
    '/// <reference types="node" />',
    '/// <reference preserve="true" types="w" />',
    "/// <reference lib='es2023' path = './x.d.ts' />",
    "import a from 'node:fs'",
    'import {\n  b,\n  c,\n} from "fs"',
    "import type { D } from './d'",
    "export * from '../e'",
    "export type { F } from 'f'",
    "import 'g'",
    "const h = await import('node:path')",
    "type I = typeof import('i')",
    "let j: import( 'j' ).J<import('j2').K>",
    "const k = require('k')",
    'const l = await import(`l`)',
    "import'm'",
    "export * from'n'",
    "import o from /* why */ 'o'",
    "import /* why */ 'p'",
    "import/* a * b */'q'",
    "export * from // why\n 'r'",
    "const s = await import(/* @vite-ignore */ 's')",
    "const t = await import(\n  // why\n  't',\n)",
    "const u = require /* why */ ( 'u' )",
    "const v = await import('v', { with: { type: 'json' } })",
    "import x = require('x')",
    "const y = { ...require('y') }",
    "const z = require?.('z')",
    "declare module 'ambient' { import q from 'inside' }",
  ].join('\n')
  expect(specifiersIn(source)).toEqual([
    ...['node', 'w', './x.d.ts'],
    ...['node:fs', 'fs', './d', '../e', 'f', 'g', 'node:path', 'i', 'j', 'j2', 'k', 'l'],
    ...['m', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'v', 'x', 'y', 'z', 'inside'],
  ])
})

test('Should report an import of a module whose name is worked out while running', () => {
  const sources = [
    'await import(name)',
    'require(name)',
    'await import(/* why */ name)',
    "await import(down ? 'a' : 'b')",
    "await import('./a' + name)",
    'await import(`./${name}`)',
  ]
  expect(sources.map((source) => specifiersIn(source))).toEqual(sources.map(() => ['(computed)']))
})

test('Should take for an import only what imports', () => {
  const source = [
    '// The lists that require (at least) one symbol.',
    "// Read from 'settings' once, as import('node:fs') would.",
    "/* require(name); export * from 'node:fs' */",
    "const words = ['from', 'import', 'require', 'import a from \"node:fs\"', Array.from('abc')]",
    'type Keys = { require(key: string): string; import: (name: string) => void }',
    'class Box { import(name: string) { return this.require(name) } require(name: string) { return name } }',
    "const asked = new Box().import('node:fs')",
    'export const meta = import.meta.url',
    'export { words, asked }',
  ].join('\n')
  expect(specifiersIn(source)).toEqual([])
})

test('Should report a source it cannot parse', () => {
  expect(specifiersIn("import fs from 'node:fs' import")).toEqual(['(unreadable)'])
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
