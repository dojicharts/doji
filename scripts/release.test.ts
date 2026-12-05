import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { changelogDate, datedChangelog, isNewer, nextVersion, versionPullRequest } from './release'

const SCRIPT = resolve(import.meta.dirname, 'release.ts')
const TITLE = /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9][a-z0-9-]*\))?!?: [a-z0-9](.*[^. ])?$/

const CHANGELOG = [
  '# Cambios de doji',
  '',
  'Qué cambia en cada versión.',
  '',
  '## Sin publicar',
  '',
  '- Algo nuevo.',
  '',
  '## 0.2.0 (04/12/2026)',
  '',
  '- Lo anterior.',
  '',
].join('\n')

const LOCK = JSON.stringify({ name: 'doji', version: '0.2.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'doji', version: '0.2.0' } } }, null, 2) + '\n'
const PACKAGE = JSON.stringify({ name: 'doji', private: true, version: '0.2.0' }, null, 2) + '\n'

const folders: string[] = []

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

const temporary = (): string => {
  const folder = mkdtempSync(join(tmpdir(), 'doji-release-'))
  folders.push(folder)
  return folder
}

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

const repository = (changelog = CHANGELOG): { origin: string; work: string; scratch: string; bin: string } => {
  const root = temporary()
  const origin = join(root, 'origin.git')
  const work = join(root, 'work')
  const scratch = join(root, 'scratch')
  const bin = join(root, 'bin')
  mkdirSync(scratch)
  mkdirSync(bin)
  git(root, 'init', '--quiet', '--bare', '--initial-branch=main', origin)
  git(root, 'clone', '--quiet', origin, work)
  git(work, 'checkout', '--quiet', '-B', 'main')
  writeFileSync(join(work, 'package.json'), PACKAGE)
  writeFileSync(join(work, 'package-lock.json'), LOCK)
  writeFileSync(join(work, 'CHANGELOG.md'), changelog)
  git(work, 'add', '.')
  git(work, 'commit', '--quiet', '-m', 'first')
  git(work, 'push', '--quiet', 'origin', 'main')
  const gh = join(bin, 'gh')
  writeFileSync(gh, `#!/bin/sh\nprintf '%s\\n' "$@" > "${join(root, 'gh-args.txt')}"\necho https://github.com/dojicharts/doji/pull/1\n`)
  chmodSync(gh, 0o755)
  return { origin, work, scratch, bin }
}

const release = (setup: ReturnType<typeof repository>, ...args: string[]) => releaseWith(setup, {}, ...args)

const releaseWith = (setup: ReturnType<typeof repository>, env: Record<string, string>, ...args: string[]) =>
  spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: setup.work,
    encoding: 'utf8',
    timeout: 30_000,
    env: { ...process.env, ...identity, TMPDIR: setup.scratch, PATH: `${setup.bin}:${process.env.PATH}`, ...env },
  })

const branches = (origin: string): string[] =>
  git(origin, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').trim().split('\n').sort()

test('Should raise the patch, the minor and the major number and reset those to its right', () => {
  expect(nextVersion('0.2.0', 'patch')).toBe('0.2.1')
  expect(nextVersion('0.2.1', 'minor')).toBe('0.3.0')
  expect(nextVersion('0.2.0', 'major')).toBe('1.0.0')
})

test('Should accept a version above the current one', () => {
  expect(nextVersion('0.2.0', '0.3.0')).toBe('0.3.0')
})

test('Should refuse what is not a keyword or a version of three numbers', () => {
  for (const wanted of ['v0.3.0', '0.3', '0.3.0-prueba', 'banana']) {
    expect(() => nextVersion('0.2.0', wanted)).toThrow(`"${wanted}" is not patch, minor, major or a version like 1.2.3`)
  }
})

test('Should refuse a version that is not above the current one', () => {
  expect(() => nextVersion('0.2.0', '0.2.0')).toThrow('0.2.0 is not newer than 0.2.0')
  expect(() => nextVersion('0.2.0', '0.1.9')).toThrow('0.1.9 is not newer than 0.2.0')
})

test('Should compare versions by number and not by text', () => {
  expect(isNewer('0.10.0', '0.9.0')).toBe(true)
  expect(isNewer('0.2.0', '0.2.0')).toBe(false)
  expect(isNewer('0.2.0', '0.10.0')).toBe(false)
})

test('Should write the date as day, month and year with two digits for day and month', () => {
  expect(changelogDate(new Date(2026, 11, 5))).toBe('05/12/2026')
  expect(changelogDate(new Date(2027, 0, 31))).toBe('31/01/2027')
})

test('Should date only the heading of what is not published yet', () => {
  const dated = datedChangelog(CHANGELOG, '0.3.0', new Date(2026, 11, 5))
  expect(dated).toBe(CHANGELOG.replace('## Sin publicar', '## 0.3.0 (05/12/2026)'))
})

test('Should refuse to publish when the changelog has nothing new on top', () => {
  const day = new Date(2026, 11, 5)
  expect(() => datedChangelog('# Cambios\n\n## 0.2.0 (04/12/2026)\n\n- Lo anterior.\n', '0.3.0', day)).toThrow('nothing to publish')
  expect(() => datedChangelog('# Cambios\n\n## 0.2.0 (04/12/2026)\n\n- A.\n\n## Sin publicar\n\n- B.\n', '0.3.0', day)).toThrow('nothing to publish')
  expect(() => datedChangelog('# Cambios\n\n## Sin publicar\n\n## 0.2.0 (04/12/2026)\n\n- A.\n', '0.3.0', day)).toThrow('is empty')
})

test('Should leave the newest heading of the changelog as the new version', () => {
  const dated = datedChangelog(CHANGELOG, '0.3.0', new Date(2026, 11, 5))
  const headings = [...dated.matchAll(/^## (.+)$/gm)].map((match) => match[1])
  expect(headings).toEqual(['0.3.0 (05/12/2026)', '0.2.0 (04/12/2026)'])
})

test('Should name the pull request after the version in a title the repository accepts', () => {
  const pullRequest = versionPullRequest('0.3.0')
  expect(pullRequest.branch).toBe('chore/version-0.3.0')
  expect(pullRequest.title).toBe('chore: raise the version to 0.3.0')
  expect(pullRequest.title).toMatch(TITLE)
  expect(pullRequest.body).toContain('v0.3.0')
})

test('Should show the changes of a dry run and push nothing', () => {
  const setup = repository()
  const done = release(setup, 'minor', '--dry-run')
  expect(done.stderr).toBe('')
  expect(done.status).toBe(0)
  expect(done.stdout).toContain('+## 0.3.0 (')
  expect(done.stdout).toContain('+  "version": "0.3.0"')
  expect(branches(setup.origin)).toEqual(['main'])
  expect(git(setup.work, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
  expect(git(setup.work, 'status', '--porcelain')).toBe('')
})

test('Should treat the dry run npm keeps for itself as a dry run', () => {
  const setup = repository()
  const done = releaseWith(setup, { npm_config_dry_run: 'true' }, 'minor')
  expect(done.status).toBe(0)
  expect(done.stdout).toContain('Dry run: nothing was committed or pushed.')
  expect(branches(setup.origin)).toEqual(['main'])
})

test('Should push the version branch with only the three files changed and open its pull request', () => {
  const setup = repository()
  const done = release(setup, 'minor')
  expect(done.stderr).toBe('')
  expect(done.status).toBe(0)
  expect(done.stdout).toContain('https://github.com/dojicharts/doji/pull/1')
  expect(branches(setup.origin)).toEqual(['chore/version-0.3.0', 'main'])
  expect(git(setup.origin, 'log', '-1', '--format=%s', 'chore/version-0.3.0').trim()).toBe('chore: raise the version to 0.3.0')
  expect(git(setup.origin, 'diff', '--name-only', 'main', 'chore/version-0.3.0').trim().split('\n')).toEqual(['CHANGELOG.md', 'package-lock.json', 'package.json'])
  expect(JSON.parse(git(setup.origin, 'show', 'chore/version-0.3.0:package.json')).version).toBe('0.3.0')
  expect(JSON.parse(git(setup.origin, 'show', 'chore/version-0.3.0:package-lock.json')).packages[''].version).toBe('0.3.0')
  expect(git(setup.origin, 'show', 'chore/version-0.3.0:CHANGELOG.md')).toMatch(/^## 0\.3\.0 \(\d{2}\/\d{2}\/\d{4}\)$/m)
  const args = readFileSync(join(setup.work, '..', 'gh-args.txt'), 'utf8').split('\n')
  expect(args.slice(0, 9)).toEqual(['pr', 'create', '--base', 'main', '--head', 'chore/version-0.3.0', '--title', 'chore: raise the version to 0.3.0', '--body'])
  expect(git(setup.work, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
  expect(git(setup.work, 'branch', '--show-current').trim()).toBe('main')
  expect(git(setup.work, 'status', '--porcelain')).toBe('')
  expect(readFileSync(join(setup.work, 'package.json'), 'utf8')).toBe(PACKAGE)
})

test('Should refuse a version whose tag is already on origin', () => {
  const setup = repository()
  git(setup.work, 'tag', 'v0.3.0')
  git(setup.work, 'push', '--quiet', 'origin', 'v0.3.0')
  const done = release(setup, '0.3.0')
  expect(done.status).toBe(1)
  expect(done.stderr).toContain('The tag v0.3.0 already exists')
  expect(branches(setup.origin)).toEqual(['main'])
  expect(git(setup.work, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
})

test('Should refuse a version whose branch is already on origin', () => {
  const setup = repository()
  git(setup.work, 'push', '--quiet', 'origin', 'main:refs/heads/chore/version-0.3.0')
  const done = release(setup, 'minor')
  expect(done.status).toBe(1)
  expect(done.stderr).toContain('chore/version-0.3.0 already exists on origin')
})

test('Should stop before creating anything when the changelog has nothing to publish', () => {
  const setup = repository('# Cambios\n\n## 0.2.0 (04/12/2026)\n\n- Lo anterior.\n')
  const done = release(setup, 'minor')
  expect(done.status).toBe(1)
  expect(done.stderr).toContain('nothing to publish')
  expect(branches(setup.origin)).toEqual(['main'])
  expect(git(setup.work, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
})

test('Should explain how to use it when it gets no version', () => {
  const setup = repository()
  const done = release(setup)
  expect(done.status).toBe(1)
  expect(done.stderr).toContain('Usage: npm run release')
})

test('Should say how to finish by hand when the pull request cannot be opened after the push', () => {
  const setup = repository()
  writeFileSync(join(setup.bin, 'gh'), '#!/bin/sh\necho "gh: not logged in" >&2\nexit 4\n')
  const done = release(setup, 'minor')
  expect(done.status).toBe(1)
  expect(done.stderr).toContain('gh: not logged in')
  expect(done.stderr).toContain('The branch chore/version-0.3.0 was pushed')
  expect(done.stderr).toContain('git push origin --delete chore/version-0.3.0')
  expect(branches(setup.origin)).toEqual(['chore/version-0.3.0', 'main'])
  expect(git(setup.work, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
})
