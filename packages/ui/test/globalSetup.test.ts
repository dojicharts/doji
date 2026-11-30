import { execFile } from 'node:child_process'
import { mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'

const SETUP = pathToFileURL(join(import.meta.dirname, 'globalSetup.ts')).href

const SCRIPT = `
  import { mkdirSync, writeFileSync } from 'node:fs'
  import { tmpdir } from 'node:os'
  import { join } from 'node:path'
  import setup from ${JSON.stringify(SETUP)}

  setup()
  mkdirSync(join(tmpdir(), 'left', 'behind'), { recursive: true })
  writeFileSync(join(tmpdir(), 'left', 'file.json'), '{}')
  console.log(tmpdir())
  process.exit(Number(process.argv[1]))
`

const RESTART_SCRIPT = `
  import { tmpdir } from 'node:os'
  import setup from ${JSON.stringify(SETUP)}

  const state = () => ({ folder: tmpdir(), exitListeners: process.listenerCount('exit') })
  setup()
  const first = state()
  const { default: loadedAgain } = await import(${JSON.stringify(`${SETUP}?restart`)})
  loadedAgain()
  console.log(JSON.stringify([first, state()]))
`

const runNode = (temp: string, script: string, ...args: string[]): Promise<{ code: number | null; output: string }> =>
  new Promise((done) => {
    const env = { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp }
    const child = execFile(process.execPath, ['--input-type=module', '-e', script, ...args], { env }, (_error, stdout) =>
      done({ code: child.exitCode, output: stdout.trim() }),
    )
  })

test('Should run the tests with a temporary folder of their own', () => {
  expect(basename(tmpdir())).toMatch(/^doji-tests-/)
})

test.each([0, 1])('Should delete the temporary folder of a run that ends with code %i', async (code) => {
  const outside = await mkdtemp(join(tmpdir(), 'doji-setup-'))
  const run = await runNode(outside, SCRIPT, String(code))
  expect(run.code).toBe(code)
  expect(dirname(run.output)).toBe(outside)
  expect(await readdir(outside)).toEqual([])
})

test('Should keep one temporary folder when a restart in watch mode runs the setup again', async () => {
  const outside = await mkdtemp(join(tmpdir(), 'doji-setup-'))
  const run = await runNode(outside, RESTART_SCRIPT)
  expect(run.code).toBe(0)
  const [first, restarted] = JSON.parse(run.output)
  expect(restarted).toEqual(first)
  expect(dirname(first.folder)).toBe(outside)
  expect(await readdir(outside)).toEqual([])
})
