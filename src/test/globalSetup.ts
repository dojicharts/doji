import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const kept = globalThis as typeof globalThis & { dojiTestsFolder?: string }

const makeFolder = () => {
  const folder = mkdtempSync(join(tmpdir(), 'doji-tests-'))
  process.once('exit', () => rmSync(folder, { recursive: true, force: true, maxRetries: 3 }))
  return folder
}

// Every temporary folder of a run goes inside one of its own, deleted as Vitest exits: also what a test that failed,
// timed out or was interrupted left behind. Not a teardown, so that Vitest restarting in watch mode keeps the folder.
// A restart loads and calls this again in the same process: the folder, kept on globalThis, is reused, not nested.
export default () => {
  const folder = (kept.dojiTestsFolder ??= makeFolder())
  Object.assign(process.env, { TMPDIR: folder, TEMP: folder, TMP: folder })
}
