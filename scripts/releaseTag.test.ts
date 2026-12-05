import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { tagToPublish } from './releaseTag'

const SCRIPT = resolve(import.meta.dirname, 'releaseTag.ts')
const NEVER = () => undefined
const HEAD = 'c0ffee'

const folders: string[] = []

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

const identity = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
}

const git = (cwd: string, ...args: string[]): string => {
  const done = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...identity } })
  if (done.status !== 0) throw new Error(`git ${args.join(' ')}: ${done.stderr}`)
  return done.stdout
}

const history = (): { work: string; first: string } => {
  const root = mkdtempSync(join(tmpdir(), 'doji-release-tag-'))
  folders.push(root)
  const origin = join(root, 'origin.git')
  const work = join(root, 'work')
  git(root, 'init', '--quiet', '--bare', '--initial-branch=main', origin)
  git(root, 'clone', '--quiet', origin, work)
  git(work, 'checkout', '--quiet', '-B', 'main')
  writeFileSync(join(work, 'package.json'), JSON.stringify({ version: '0.2.0' }))
  git(work, 'add', '.')
  git(work, 'commit', '--quiet', '-m', 'first')
  const first = git(work, 'rev-parse', 'HEAD').trim()
  writeFileSync(join(work, 'package.json'), JSON.stringify({ version: '0.3.0' }))
  git(work, 'commit', '--quiet', '-am', 'second')
  git(work, 'push', '--quiet', 'origin', 'main')
  return { work, first }
}

const tagFor = (work: string, before: string, head?: string) =>
  spawnSync(process.execPath, [SCRIPT, before, ...(head ? [head] : [])], { cwd: work, encoding: 'utf8', timeout: 30_000 })

test('Should tag the version that a push raises', () => {
  expect(tagToPublish('0.2.0', '0.3.0', NEVER, HEAD)).toEqual({ tag: 'v0.3.0' })
})

test('Should tag nothing when the version stays the same', () => {
  expect(tagToPublish('0.3.0', '0.3.0', NEVER, HEAD)).toEqual({ skip: 'The version is still 0.3.0' })
})

test('Should tag nothing when the version goes down', () => {
  expect(tagToPublish('0.3.0', '0.2.0', NEVER, HEAD)).toHaveProperty('skip')
})

test('Should tag nothing when the tag is already on another commit', () => {
  expect(tagToPublish('0.2.0', '0.3.0', (tag) => (tag === 'v0.3.0' ? 'abc123' : undefined), HEAD)).toEqual({
    skip: 'v0.3.0 already exists on another commit',
  })
})

test('Should give the tag again when it is already on the pushed commit', () => {
  expect(tagToPublish('0.2.0', '0.3.0', (tag) => (tag === 'v0.3.0' ? HEAD : undefined), HEAD)).toEqual({ tag: 'v0.3.0' })
})

test('Should tag nothing when there is no earlier version to compare with', () => {
  expect(tagToPublish(undefined, '0.3.0', NEVER, HEAD)).toHaveProperty('skip')
})

test('Should tag nothing when the version is not three numbers', () => {
  expect(tagToPublish('0.2.0', '0.3', NEVER, HEAD)).toHaveProperty('skip')
})

test('Should print the tag to create when the commit raised the version', () => {
  const { work, first } = history()
  const done = tagFor(work, first)
  expect(done.status).toBe(0)
  expect(done.stdout).toBe('v0.3.0\n')
})

test('Should print nothing and say why when the tag is on origin at another commit', () => {
  const { work, first } = history()
  git(work, 'tag', 'v0.3.0', first)
  git(work, 'push', '--quiet', 'origin', 'v0.3.0')
  const done = tagFor(work, first)
  expect(done.status).toBe(0)
  expect(done.stdout).toBe('')
  expect(done.stderr).toContain('v0.3.0 already exists on another commit')
})

test('Should print the tag again when origin has it on the pushed commit, as a run repeated after a failure needs', () => {
  const { work, first } = history()
  git(work, 'tag', 'v0.3.0')
  git(work, 'push', '--quiet', 'origin', 'v0.3.0')
  const done = tagFor(work, first, git(work, 'rev-parse', 'HEAD').trim())
  expect(done.status).toBe(0)
  expect(done.stdout).toBe('v0.3.0\n')
})

test('Should find the commit of an annotated tag', () => {
  const { work, first } = history()
  git(work, 'tag', '-a', 'v0.3.0', '-m', 'v0.3.0')
  git(work, 'push', '--quiet', 'origin', 'v0.3.0')
  expect(tagFor(work, first, git(work, 'rev-parse', 'HEAD').trim()).stdout).toBe('v0.3.0\n')
  expect(tagFor(work, first, first).stdout).toBe('')
})

test('Should print nothing when the push is the first commit of the branch', () => {
  const { work } = history()
  const done = tagFor(work, '0000000000000000000000000000000000000000')
  expect(done.status).toBe(0)
  expect(done.stdout).toBe('')
  expect(done.stderr).toContain('earlier commit')
})
