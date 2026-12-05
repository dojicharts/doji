import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const UNRELEASED = '## Sin publicar'
const FILES = ['CHANGELOG.md', 'package-lock.json', 'package.json']

const numbersOf = (version: string): number[] => version.split('.').map(Number)

export const isNewer = (version: string, than: string): boolean => {
  const others = numbersOf(than)
  const gap = numbersOf(version)
    .map((number, index) => number - others[index])
    .find((difference) => difference !== 0)
  return gap !== undefined && gap > 0
}

export const nextVersion = (current: string, wanted: string): string => {
  const [major, minor, patch] = numbersOf(current)
  const next =
    wanted === 'patch'
      ? `${major}.${minor}.${patch + 1}`
      : wanted === 'minor'
        ? `${major}.${minor + 1}.0`
        : wanted === 'major'
          ? `${major + 1}.0.0`
          : wanted
  if (!VERSION.test(next)) throw new Error(`"${wanted}" is not patch, minor, major or a version like 1.2.3`)
  if (!isNewer(next, current)) throw new Error(`${next} is not newer than ${current}`)
  return next
}

export const changelogDate = (day: Date): string =>
  [day.getDate(), day.getMonth() + 1, day.getFullYear()].map((part, index) => String(part).padStart(index === 2 ? 4 : 2, '0')).join('/')

export const datedChangelog = (changelog: string, version: string, day: Date): string => {
  const lines = changelog.split('\n')
  const first = lines.findIndex((line) => line.startsWith('## '))
  if (first === -1 || lines[first].trimEnd() !== UNRELEASED) throw new Error(`There is nothing to publish: CHANGELOG.md has no "${UNRELEASED}" section on top`)
  const next = lines.findIndex((line, index) => index > first && line.startsWith('## '))
  const section = lines.slice(first + 1, next === -1 ? undefined : next)
  if (!section.some((line) => line.trim() !== '')) throw new Error(`There is nothing to publish: "${UNRELEASED}" in CHANGELOG.md is empty`)
  lines[first] = `## ${version} (${changelogDate(day)})`
  return lines.join('\n')
}

export const versionPullRequest = (version: string): { branch: string; title: string; body: string } => ({
  branch: `chore/version-${version}`,
  title: `chore: raise the version to ${version}`,
  body: [
    `Raises doji to ${version} and dates the changelog, as CONTRIBUTING.md › Versiones says.`,
    '',
    `When it merges, GitHub Actions puts the tag \`v${version}\` on its commit and publishes the Mac, Windows and Linux installers with the signed automatic update.`,
  ].join('\n'),
})

const run = (command: string, args: string[], cwd?: string): string =>
  execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

const remoteHas = (kind: 'tags' | 'heads', ref: string): boolean => run('git', ['ls-remote', `--${kind}`, 'origin', ref]).trim() !== ''

const publish = (wanted: string, dryRun: boolean): void => {
  const root = run('git', ['rev-parse', '--show-toplevel']).trim()
  run('git', ['fetch', '--quiet', 'origin', 'main'], root)
  const current = (JSON.parse(run('git', ['show', 'origin/main:package.json'], root)) as { version: string }).version
  const next = nextVersion(current, wanted)
  const changelog = datedChangelog(run('git', ['show', 'origin/main:CHANGELOG.md'], root), next, new Date())
  const pullRequest = versionPullRequest(next)
  if (remoteHas('tags', `refs/tags/v${next}`)) throw new Error(`The tag v${next} already exists`)
  if (remoteHas('heads', `refs/heads/${pullRequest.branch}`)) {
    throw new Error(`The branch ${pullRequest.branch} already exists on origin: is there a pull request for this version already?`)
  }
  const folder = mkdtempSync(join(tmpdir(), 'doji-release-'))
  try {
    run('git', ['worktree', 'add', '--quiet', '--detach', folder, 'origin/main'], root)
    run('npm', ['version', next, '--no-git-tag-version'], folder)
    writeFileSync(join(folder, 'CHANGELOG.md'), changelog)
    const changed = run('git', ['diff', '--name-only'], folder).trim().split('\n').sort()
    if (changed.join() !== FILES.join()) throw new Error(`Expected changes in ${FILES.join(', ')} and found ${changed.join(', ')}`)
    if (dryRun) {
      console.log(run('git', ['diff'], folder))
      console.log('Dry run: nothing was committed or pushed.')
      return
    }
    run('git', ['commit', '--quiet', '-am', pullRequest.title], folder)
    run('git', ['push', '--quiet', 'origin', `HEAD:refs/heads/${pullRequest.branch}`], folder)
    let url: string
    try {
      url = run(
        'gh',
        ['pr', 'create', '--base', 'main', '--head', pullRequest.branch, '--title', pullRequest.title, '--body', pullRequest.body],
        folder,
      ).trim()
    } catch (error) {
      const failed = error as { stderr?: string }
      throw new Error(
        [
          failed.stderr?.trim() || (error instanceof Error ? error.message : String(error)),
          `The branch ${pullRequest.branch} was pushed but its pull request was not opened. Open it with:`,
          `  gh pr create --base main --head ${pullRequest.branch} --title "${pullRequest.title}"`,
          `or remove the branch with: git push origin --delete ${pullRequest.branch}`,
        ].join('\n'),
      )
    }
    console.log(url)
    console.log(`When it merges, GitHub Actions tags v${next} and publishes it.`)
  } finally {
    try {
      run('git', ['worktree', 'remove', '--force', folder], root)
    } catch {
      rmSync(folder, { recursive: true, force: true })
      run('git', ['worktree', 'prune'], root)
    }
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run') || process.env.npm_config_dry_run === 'true'
  const [wanted, ...others] = args.filter((arg) => arg !== '--dry-run')
  if (!wanted || others.length > 0) {
    console.error('Usage: npm run release -- <patch|minor|major|X.Y.Z> [--dry-run]')
    process.exit(1)
  }
  try {
    publish(wanted, dryRun)
  } catch (error) {
    const failed = error as { stderr?: string }
    console.error(failed.stderr?.trim() || (error instanceof Error ? error.message : String(error)))
    process.exit(1)
  }
}
