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
