import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { readInstallers, updateManifest } from './updateManifest'

const FILES = [
  'doji_0.2.0_universal.dmg',
  'doji_0.2.0_universal.app.tar.gz',
  'doji_0.2.0_universal.app.tar.gz.sig',
  'doji_0.2.0_x64-setup.exe',
  'doji_0.2.0_x64-setup.exe.sig',
  'doji_0.2.0_amd64.AppImage',
  'doji_0.2.0_amd64.AppImage.sig',
  'doji_0.2.0_amd64.deb',
  'doji_0.2.0_amd64.deb.sig',
  'doji-0.2.0-1.x86_64.rpm',
  'doji-0.2.0-1.x86_64.rpm.sig',
]

const build = (over: Partial<Parameters<typeof updateManifest>[0]> = {}) =>
  updateManifest({
    files: FILES,
    signatureOf: (name) => (name.endsWith('.sig') ? undefined : `signature of ${name}`),
    tag: 'v0.2.0',
    version: '0.2.0',
    repository: 'dojicharts/doji',
    date: new Date('2026-12-04T10:00:00Z'),
    ...over,
  })

test('Should point every system and installer at its file and signature, with the tag in the address', () => {
  const { platforms } = build()
  const base = 'https://github.com/dojicharts/doji/releases/download/v0.2.0/'
  const expected = {
    'darwin-aarch64': 'doji_0.2.0_universal.app.tar.gz',
    'darwin-x86_64': 'doji_0.2.0_universal.app.tar.gz',
    'darwin-aarch64-app': 'doji_0.2.0_universal.app.tar.gz',
    'darwin-x86_64-app': 'doji_0.2.0_universal.app.tar.gz',
    'windows-x86_64': 'doji_0.2.0_x64-setup.exe',
    'windows-x86_64-nsis': 'doji_0.2.0_x64-setup.exe',
    'linux-x86_64-appimage': 'doji_0.2.0_amd64.AppImage',
    'linux-x86_64-deb': 'doji_0.2.0_amd64.deb',
    'linux-x86_64-rpm': 'doji-0.2.0-1.x86_64.rpm',
  }
  expect(Object.keys(platforms).sort()).toEqual(Object.keys(expected).sort())
  for (const [key, name] of Object.entries(expected)) {
    expect(platforms[key]).toEqual({ signature: `signature of ${name}`, url: `${base}${name}` })
  }
})

test('Should announce the version it is given even when the tag has a prerelease suffix', () => {
  const manifest = build({ tag: 'v0.2.0-prueba', version: '0.2.0' })
  expect(manifest.version).toBe('0.2.0')
  expect(manifest.notes).toBe('https://github.com/dojicharts/doji/releases/tag/v0.2.0-prueba')
  expect(manifest.pub_date).toBe('2026-12-04T10:00:00.000Z')
  expect(manifest.platforms['windows-x86_64'].url).toContain('/download/v0.2.0-prueba/')
})

test('Should fail when an update file has no signature', () => {
  const signatureOf = (name: string) => (name.endsWith('.deb') ? undefined : 'signature')
  expect(() => build({ signatureOf })).toThrow('doji_0.2.0_amd64.deb has no signature')
  expect(() => build({ signatureOf: (name) => (name.endsWith('.deb') ? '  \n' : 'signature') })).toThrow('has no signature')
})

test('Should fail when an update file is missing or there are two of one kind', () => {
  expect(() => build({ files: FILES.filter((name) => !name.endsWith('.AppImage')) })).toThrow('found 0')
  expect(() => build({ files: [...FILES, 'other_amd64.deb'] })).toThrow('found 2')
})

test('Should not offer the AppImage to a copy that was not installed from it', () => {
  const keys = Object.keys(build().platforms)
  expect(keys).not.toContain('linux-x86_64')
  expect(keys).not.toContain('darwin-universal')
})

test('Should ignore signature and disk image files when looking for the update files', () => {
  const { platforms } = build({ files: [...FILES, 'doji_0.2.0_universal.dmg.sig', 'doji_0.2.0_universal.dmg'] })
  expect(Object.keys(platforms)).toHaveLength(9)
  expect(Object.values(platforms).some((platform) => platform.url.endsWith('.dmg'))).toBe(false)
})

const folders: string[] = []

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

const nestedFolder = (): string => {
  const folder = mkdtempSync(join(tmpdir(), 'doji-manifest-'))
  folders.push(folder)
  const place = (where: string, name: string, content: string): void => {
    mkdirSync(join(folder, where), { recursive: true })
    writeFileSync(join(folder, where, name), content)
  }
  for (const name of FILES) place(name.endsWith('.sig') ? 'sigs' : (name.split('.').at(-1) ?? 'other'), name, name.endsWith('.sig') ? 'signature' : '')
  return folder
}

test('Should find the files and their signatures in folders inside folders, as the download of the installers leaves them', () => {
  const found = readInstallers(nestedFolder())
  expect([...found.files].sort()).toEqual([...FILES].sort())
  expect(found.signatureOf('doji_0.2.0_amd64.deb')).toBe('signature')
  expect(found.signatureOf('doji_0.2.0_universal.dmg')).toBeUndefined()
})

test('Should print the manifest from the command line, and fail with a message when a signature is missing', () => {
  const folder = nestedFolder()
  const run = () => spawnSync(process.execPath, [join(import.meta.dirname, 'updateManifest.ts'), folder, 'v0.2.0', '0.2.0', 'dojicharts/doji'], { encoding: 'utf8' })
  const good = run()
  expect(good.status).toBe(0)
  expect(Object.keys((JSON.parse(good.stdout) as { platforms: object }).platforms)).toHaveLength(9)
  rmSync(join(folder, 'sigs', 'doji_0.2.0_amd64.deb.sig'))
  const bad = run()
  expect(bad.status).toBe(1)
  expect(bad.stderr).toContain('::error::doji_0.2.0_amd64.deb has no signature')
  expect(bad.stdout).toBe('')
})
