import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { isNewer } from './release.ts'

const VERSION = /^\d+\.\d+\.\d+$/

export const tagToPublish = (
  before: string | undefined,
  now: string,
  tagCommit: (tag: string) => string | undefined,
  head: string,
): { tag: string } | { skip: string } => {
  if (!VERSION.test(now)) return { skip: `"${now}" is not a version like 1.2.3` }
  if (before === undefined) return { skip: 'There is no earlier commit to compare with' }
  if (now === before) return { skip: `The version is still ${now}` }
  if (!isNewer(now, before)) return { skip: `The version went down, from ${before} to ${now}` }
  const existing = tagCommit(`v${now}`)
  if (existing !== undefined && existing !== head) return { skip: `v${now} already exists on another commit` }
  return { tag: `v${now}` }
}

const git = (args: string[]): string => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

const versionBefore = (commit: string): string | undefined => {
  if (/^0+$/.test(commit)) return undefined
  try {
    return (JSON.parse(git(['show', `${commit}:package.json`])) as { version: string }).version
  } catch {
    return undefined
  }
}

const tagCommitOnOrigin = (tag: string): string | undefined => {
  const lines = git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`, `refs/tags/${tag}^{}`])
    .trim()
    .split('\n')
    .filter((line) => line !== '')
  const peeled = lines.find((line) => line.endsWith('^{}')) ?? lines[0]
  return peeled?.split('\t')[0]
}

if (import.meta.main) {
  const [commit, head = git(['rev-parse', 'HEAD']).trim()] = process.argv.slice(2)
  if (!commit) {
    console.error('Usage: node scripts/releaseTag.ts <commit before the push> [commit pushed]')
    process.exit(1)
  }
  try {
    const now = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version
    const result = tagToPublish(versionBefore(commit), now, tagCommitOnOrigin, head)
    if ('tag' in result) console.log(result.tag)
    else console.error(result.skip)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
