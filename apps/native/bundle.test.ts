import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

const SRC_TAURI = resolve(import.meta.dirname, 'src-tauri')

test('Should sign the Mac app ad hoc, so macOS lets a downloaded copy open instead of calling it damaged', async () => {
  const config = JSON.parse(await readFile(resolve(SRC_TAURI, 'tauri.macos.conf.json'), 'utf8')) as {
    bundle: { macOS: { signingIdentity: string } }
  }
  expect(config.bundle.macOS.signingIdentity).toBe('-')
})
