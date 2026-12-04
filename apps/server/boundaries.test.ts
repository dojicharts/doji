import { readFile, readdir } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { parseSync } from 'vite'
import { expect, test } from 'vitest'

const ROOT = resolve(import.meta.dirname, '../..')

// Every kind of file that can import another.
const SOURCE = /\.[cm]?[jt]sx?$/
const TEST_SOURCE = /\.test\.[cm]?[jt]sx?$/

// What npm installs is no part of doji, nor is what the desktop app builds.
const BUILT = ['apps/native/dist', 'apps/native/src-tauri/target', 'apps/native/src-tauri/gen'].map((folder) => join(ROOT, folder))

const isInstalled = (folder: string): boolean =>
  relative(ROOT, folder).split(sep).includes('node_modules') || BUILT.some((built) => folder === built || folder.startsWith(built + sep))

const sourcesIn = async (folder: string): Promise<string[]> => {
  const entries = await readdir(join(ROOT, folder), { withFileTypes: true, recursive: true })
  return entries
    .filter((entry) => entry.isFile() && SOURCE.test(entry.name) && !isInstalled(entry.parentPath))
    .map((entry) => join(entry.parentPath, entry.name))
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

// A target itself counts, as well as what it holds: an import of a folder loads the index file in it.
const isOrIsWithin = (path: string, target: string): boolean => path === join(ROOT, target) || isWithin(path, target)

// Whether the name a source imports by is a path to one of the targets or into it.
const reaches = (file: string, name: string, targets: string[]): boolean =>
  name.startsWith('.') && targets.some((target) => isOrIsWithin(resolve(dirname(file), name), target))

// The sources of a folder, tests included, that import by a path anything of one of the targets.
const importersOf = async (folder: string, targets: string[]): Promise<string[]> => {
  const files = await sourcesIn(folder)
  const importing = await Promise.all(
    files.map(async (file) => specifiersIn(await readFile(file, 'utf8'), file).some((name) => reaches(file, name, targets))),
  )
  return files.filter((_, index) => importing[index]).map((file) => relative(ROOT, file))
}

// What the sources of a folder, tests aside, import from anywhere but the folders allowed (or the packages by name): Node,
// a package or another part of doji.
const straysOf = async (folder: string, allowed: string[], packages: string[] = [], apart: string[] = []): Promise<string[]> => {
  const files = (await sourcesIn(folder)).filter((file) => !TEST_SOURCE.test(file) && !apart.some((part) => isOrIsWithin(file, part)))
  const strays = await Promise.all(
    files.map(async (file) =>
      specifiersIn(await readFile(file, 'utf8'), file)
        .filter((name) =>
          name.startsWith('.')
            ? !allowed.some((inside) => isOrIsWithin(resolve(dirname(file), name), inside))
            : !packages.some((own) => name === own || name.startsWith(`${own}/`)),
        )
        .map((name) => `${relative(ROOT, file)} imports ${name}`),
    ),
  )
  return strays.flat()
}

test('Should see what a part imports from another', async () => {
  expect(await importersOf('apps/mcp', ['packages/ui'])).toContain(join('apps', 'mcp', 'index.ts'))
  expect(await importersOf('packages/ui', ['apps/server'])).toContain(join('packages', 'ui', 'test', 'connections.ts'))
  expect(await importersOf('packages/core', ['packages/shared'])).toContain(join('packages', 'core', 'routes.ts'))
})

test('Should count the import of a part by its folder, which loads the index file in it', () => {
  const from = join(ROOT, 'packages', 'ui', 'App.tsx')
  const into = ['../../apps/mcp', '../../apps/mcp/', '../../apps/mcp/tools', '../../apps/mcp/index.ts', '../../mcp']
  const elsewhere = ['../../apps/mcp-other', '../../apps', './mcp', 'mcp']
  expect(into.map((name) => reaches(from, name, ['apps/mcp', 'mcp']))).toEqual(into.map(() => true))
  expect(elsewhere.map((name) => reaches(from, name, ['apps/mcp', 'mcp']))).toEqual(elsewhere.map(() => false))
  // Whole paths are compared, so the tools in packages/mcp are not the program in mcp.
  expect(reaches(from, '../../packages/mcp', ['apps/mcp', 'mcp'])).toBe(false)
})

test('Should keep the server free of imports from the app code', async () => {
  expect(await importersOf('apps/server', ['packages/ui'])).toEqual([])
})

test('Should keep the shared code free of imports from the app and the server', async () => {
  expect(await importersOf('packages/shared', ['packages/ui', 'apps'])).toEqual([])
})

test('Should keep the desktop app free of the server and of the program for AI apps', async () => {
  expect((await sourcesIn('apps/native')).length).toBeGreaterThan(0)
  expect(await importersOf('apps/native', ['apps/server', 'apps/mcp', 'mcp'])).toEqual([])
})

test('Should keep what runs in the window of the desktop app free of Node', async () => {
  const allowed = ['apps/native', 'packages/core', 'packages/mcp', 'packages/shared', 'packages/ui', 'package.json']
  const packages = ['@modelcontextprotocol/sdk', '@tauri-apps/api', '@tauri-apps/plugin-http', '@tauri-apps/plugin-websocket', 'react', 'react-dom']
  expect(await straysOf('apps/native', allowed, packages, ['apps/native/vite.config.ts', 'apps/native/src-tauri'])).toEqual([])
})

test('Should have the desktop app run doji itself, through the client in the same process', async () => {
  expect(await importersOf('apps/native', ['packages/ui/api/inProcessClient'])).toContain(join('apps', 'native', 'openDoji.ts'))
})

test('Should keep the program for AI apps talking to doji only through its API', async () => {
  expect(await importersOf('apps/mcp', ['apps/server', 'packages/core'])).toEqual([])
  expect(await importersOf('packages/mcp', ['apps/server', 'packages/core'])).toEqual([])
})

test('Should keep the tools for AI apps free of Node, of core and of the server', async () => {
  expect((await sourcesIn('packages/mcp')).length).toBeGreaterThan(0)
  const allowed = ['packages/mcp', 'packages/shared', 'packages/ui/domain', 'packages/ui/state/appReducer']
  expect(await straysOf('packages/mcp', allowed, ['@modelcontextprotocol/sdk', 'zod'])).toEqual([])
})

test('Should keep the app free of imports from the program for AI apps', async () => {
  expect(await importersOf('packages/ui', ['apps/mcp', 'mcp', 'packages/mcp'])).toEqual([])
})

test('Should keep the core free of Node, of packages and of the rest of doji but the shared code', async () => {
  expect((await sourcesIn('packages/core')).length).toBeGreaterThan(0)
  expect(await straysOf('packages/core', ['packages/core', 'packages/shared'])).toEqual([])
})

test('Should keep the shared code to itself', async () => {
  expect(await straysOf('packages/shared', ['packages/shared'])).toEqual([])
})

// npm links each part in node_modules by its name, and an import by that name would get past every rule that reads paths.
test('Should have the parts of doji import one another by their path, which these rules read', async () => {
  const files = (await Promise.all(['packages', 'apps', 'scripts', 'mcp'].map((folder) => sourcesIn(folder)))).flat()
  const byName = await Promise.all(
    files.map(async (file) =>
      specifiersIn(await readFile(file, 'utf8'), file)
        .filter((name) => name.startsWith('@doji/'))
        .map((name) => `${relative(ROOT, file)} imports ${name}`),
    ),
  )
  expect(files.length).toBeGreaterThan(0)
  expect(byName.flat()).toEqual([])
})

// The sources of the app, tests and their helpers aside, each with its path and its text.
const appSources = async (): Promise<[string, string][]> => {
  const files = (await sourcesIn('packages/ui')).filter((file) => !TEST_SOURCE.test(file) && !isWithin(file, 'packages/ui/test'))
  return Promise.all(files.map(async (file): Promise<[string, string]> => [relative(ROOT, file), await readFile(file, 'utf8')]))
}

// What it takes to ask doji by hand: a path of its API, or one of the two ways of a browser to ask a server.
const ASKING = [/['"`]\/api\//, /\bfetch\(/, /\bEventSource\b/]
const asksByHand = (text: string): boolean => ASKING.some((way) => way.test(text))
const CLIENT = ['client.ts', 'httpClient.ts', 'inProcessClient.ts', 'tickStream.ts'].map((name) => join('packages', 'ui', 'api', name))

// The imports of a source that leave nothing behind when it is built.
const typeImportsIn = (source: string, file: string): string[] =>
  nodesIn(parseSync(file, source).program)
    .filter((node) => node.type === 'ImportDeclaration' && node.importKind === 'type')
    .map((node) => textOf(node.source))

// The names a source gives modules in any other way, once for each time it does.
const otherThanTypeImportsIn = (source: string, file: string): string[] => {
  const unmatched = typeImportsIn(source, file)
  return specifiersIn(source, file).filter((name) => {
    const at = unmatched.indexOf(name)
    if (at >= 0) unmatched.splice(at, 1)
    return at < 0
  })
}

// The sources of the app that import a module, or anything within a folder, with the names they import it by.
const appImportsOf = (sources: [string, string][], target: string): { file: string; name: string; text: string }[] =>
  sources.flatMap(([file, text]) =>
    specifiersIn(text, file)
      .filter((name) => {
        const path = resolve(ROOT, dirname(file), name).replace(SOURCE, '')
        return name.startsWith('.') && isOrIsWithin(path, target)
      })
      .map((name) => ({ file, name, text })),
  )

test('Should keep the app talking to doji only through its client', async () => {
  const askers = (await appSources()).filter(([, text]) => asksByHand(text)).map(([file]) => file)
  expect(askers).toContain(join('packages', 'ui', 'api', 'httpClient.ts'))
  expect(askers.filter((file) => !CLIENT.includes(file))).toEqual([])
})

test('Should tell asking doji by hand from asking its client', () => {
  const byHand = ["fetch('/health')", 'new EventSource(url)', "get('/api/state')", 'src={`/api/logo?symbol=${symbol}`}']
  const throughIt = ['refetch()', 'fetchRef.current(symbol)', 'doji.getState()', 'https://example.com/api/', '// asks the API']
  expect(byHand.map(asksByHand)).toEqual(byHand.map(() => true))
  expect(throughIt.map(asksByHand)).toEqual(throughIt.map(() => false))
})

test('Should see a module named by more than an import of its types, though its types are imported too', () => {
  const types = "import type { Doji } from '../core'"
  const others = [
    "/// <reference path='../core' />",
    "import { createDoji } from '../core'",
    "import { type Doji, createDoji } from '../core'",
    "import '../core'",
    "export { createDoji } from '../core'",
    "export type { Doji } from '../core'",
    "const core = await import('../core')",
    "type Core = typeof import('../core')",
  ]
  expect(otherThanTypeImportsIn(`${types}\nimport type { Ports } from '../core'`, 'source.ts')).toEqual([])
  // Before the import of types or after it.
  expect(others.map((line) => otherThanTypeImportsIn(`${types}\n${line}`, 'source.ts'))).toEqual(others.map(() => ['../core']))
  expect(others.map((line) => otherThanTypeImportsIn(`${line}\n${types}`, 'source.ts'))).toEqual(others.map(() => ['../core']))
})

test('Should keep the core out of the app, which knows no more than its types', async () => {
  const imports = appImportsOf(await appSources(), join('packages', 'core'))
  expect([...new Set(imports.map(({ file }) => file))]).toEqual([join('packages', 'ui', 'api', 'inProcessClient.ts')])
  expect(imports.filter(({ file, name, text }) => otherThanTypeImportsIn(text, file).includes(name))).toEqual([])
})

test('Should leave to the context of the app which client it uses', async () => {
  const sources = await appSources()
  const importersOfClient = (name: string) => appImportsOf(sources, join('packages', 'ui', 'api', name)).map(({ file }) => file)
  expect(importersOfClient('httpClient')).toEqual([join('packages', 'ui', 'api', 'DojiContext.ts')])
  // The app that runs doji itself will: nothing in this one does yet.
  expect(importersOfClient('inProcessClient')).toEqual([])
  // The connection to a server's stream is part of the client over HTTP.
  expect(importersOfClient('tickStream')).toEqual([join('packages', 'ui', 'api', 'httpClient.ts')])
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
