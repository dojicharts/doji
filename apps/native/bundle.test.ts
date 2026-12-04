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

test('Should build for Windows one installer that needs no admin rights and installs WebView2 when it is missing', async () => {
  const config = JSON.parse(await readFile(resolve(SRC_TAURI, 'tauri.windows.conf.json'), 'utf8')) as {
    bundle: {
      active: boolean
      targets: string[]
      windows: { nsis: { installMode: string }; webviewInstallMode: { type: string } }
    }
  }
  expect(config.bundle.active).toBe(true)
  expect(config.bundle.targets).toEqual(['nsis'])
  expect(config.bundle.windows.nsis.installMode).toBe('currentUser')
  expect(config.bundle.windows.webviewInstallMode.type).toBe('downloadBootstrapper')
})

test('Should build for Linux an AppImage, a deb and an rpm', async () => {
  const config = JSON.parse(await readFile(resolve(SRC_TAURI, 'tauri.linux.conf.json'), 'utf8')) as {
    bundle: { active: boolean; targets: string[] }
  }
  expect(config.bundle.active).toBe(true)
  expect([...config.bundle.targets].sort()).toEqual(['appimage', 'deb', 'rpm'])
})

test("Should check for updates at doji's GitHub releases with doji's public key and accept only updates signed for the version they announce", async () => {
  const config = JSON.parse(await readFile(resolve(SRC_TAURI, 'tauri.conf.json'), 'utf8')) as {
    plugins: { updater: { pubkey: string; endpoints: string[]; requireSignedVersion: boolean; windows: { installMode: string } } }
  }
  const updater = config.plugins.updater
  expect(updater.endpoints).toEqual(['https://github.com/dojicharts/doji/releases/latest/download/latest.json'])
  expect(Buffer.from(updater.pubkey, 'base64').toString('utf8')).toMatch(/^untrusted comment: minisign public key/)
  expect(updater.requireSignedVersion).toBe(true)
  expect(Object.keys(updater).filter((key) => key.startsWith('dangerous'))).toEqual([])
  expect(updater.windows.installMode).toBe('passive')
})

test('Should sign the updates only when GitHub Actions publishes a version, so a build on your computer needs no key', async () => {
  const shipped = JSON.parse(await readFile(resolve(SRC_TAURI, 'tauri.conf.json'), 'utf8')) as { bundle: Record<string, unknown> }
  const release = JSON.parse(await readFile(resolve(SRC_TAURI, 'tauri.release.conf.json'), 'utf8')) as {
    bundle: { createUpdaterArtifacts: boolean }
  }
  expect(shipped.bundle).not.toHaveProperty('createUpdaterArtifacts')
  expect(release.bundle.createUpdaterArtifacts).toBe(true)
  const workflow = await readFile(resolve(import.meta.dirname, '../../.github/workflows/release.yml'), 'utf8')
  expect(workflow).toContain('--config src-tauri/tauri.release.conf.json')
  expect(workflow).toContain('secrets.TAURI_SIGNING_PRIVATE_KEY')
  expect(workflow).toContain('node scripts/updateManifest.ts')
})
