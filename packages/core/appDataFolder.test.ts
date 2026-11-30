import { mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { expect, test } from 'vitest'
import { createNodeFiles } from '../../apps/server/node/files'
import { createNodeSecrets } from '../../apps/server/node/secrets'
import { type AppPlace, appDataFolder } from './appDataFolder'

// The folder, which also has to be a full path with nothing to spare by Node's rules for that system.
const folderOf = (system: AppPlace['system'], home: string, env: AppPlace['env'] = {}): string => {
  const folder = appDataFolder({ system, home, env })
  const rules = system === 'windows' ? win32 : posix
  expect(rules.isAbsolute(folder)).toBe(true)
  expect(rules.normalize(folder)).toBe(folder)
  return folder
}

const ON_MACOS = '/Users/ana/Library/Application Support/doji'
const ON_WINDOWS = 'C:\\Users\\ana\\AppData\\Roaming\\doji'
const ON_LINUX = '/home/ana/.local/share/doji'

test('Should keep the data of an app where each system keeps it', () => {
  expect(folderOf('macos', '/Users/ana')).toBe(ON_MACOS)
  expect(folderOf('windows', 'C:\\Users\\ana', { APPDATA: 'C:\\Users\\ana\\AppData\\Roaming' })).toBe(ON_WINDOWS)
  expect(folderOf('linux', '/home/ana')).toBe(ON_LINUX)
})

test('Should follow the variable with which a system moves it', () => {
  expect(folderOf('linux', '/home/ana', { XDG_DATA_HOME: '/datos' })).toBe('/datos/doji')
  for (const APPDATA of ['D:\\Perfil móvil\\Roaming', '\\\\servidor\\perfiles\\ana\\Roaming']) {
    expect(folderOf('windows', 'C:\\Users\\ana', { APPDATA })).toBe(`${APPDATA}\\doji`)
  }
})

test('Should take no notice of a variable that is not a full path', () => {
  for (const XDG_DATA_HOME of [undefined, '', ' ', 'datos', './x', '~/.datos']) {
    expect(folderOf('linux', '/home/ana', { XDG_DATA_HOME })).toBe(ON_LINUX)
  }
  for (const APPDATA of [undefined, '', 'AppData', 'C:Roaming', '\\Roaming', '/Roaming', '%APPDATA%']) {
    expect(folderOf('windows', 'C:\\Users\\ana', { APPDATA })).toBe(ON_WINDOWS)
  }
})

test('Should take no notice of the variables of another system', () => {
  expect(folderOf('macos', '/Users/ana', { APPDATA: '/appdata', XDG_DATA_HOME: '/xdg' })).toBe(ON_MACOS)
  expect(folderOf('linux', '/home/ana', { APPDATA: '/appdata' })).toBe(ON_LINUX)
  expect(folderOf('windows', 'C:\\Users\\ana', { XDG_DATA_HOME: 'D:\\xdg' })).toBe(ON_WINDOWS)
})

test('Should add no separator that is there already', () => {
  expect(folderOf('linux', '/home/ana', { XDG_DATA_HOME: '/datos/' })).toBe('/datos/doji')
  expect(folderOf('linux', '/home/ana', { XDG_DATA_HOME: '/' })).toBe('/doji')
  expect(folderOf('macos', '/Users/ana/')).toBe(ON_MACOS)
  const roamings = [
    ['C:\\', 'C:\\doji'],
    ['D:\\Datos\\', 'D:\\Datos\\doji'],
    ['C:/Users/ana/AppData/Roaming', ON_WINDOWS],
  ]
  for (const [APPDATA, folder] of roamings) expect(folderOf('windows', 'C:\\Users\\ana', { APPDATA })).toBe(folder)
})

test('Should refuse a home that is not a full path, when it needs it', () => {
  const useless: [AppPlace['system'], string][] = [
    ['macos', ''],
    ['macos', 'ana'],
    ['linux', ''],
    ['linux', 'C:\\Users\\ana'],
    ['windows', ''],
    ['windows', '/Users/ana'],
    ['windows', '\\Users\\ana'],
  ]
  for (const [system, home] of useless) expect(() => appDataFolder({ system, home, env: {} })).toThrow(`"${home}"`)
  expect(folderOf('linux', '', { XDG_DATA_HOME: '/datos' })).toBe('/datos/doji')
  expect(folderOf('windows', '', { APPDATA: 'D:\\Datos' })).toBe('D:\\Datos\\doji')
})

const IN_HOME: Record<AppPlace['system'], string[]> = {
  macos: ['Library', 'Application Support', 'doji'],
  windows: ['AppData', 'Roaming', 'doji'],
  linux: ['.local', 'share', 'doji'],
}

// The systems whose paths the disk of this machine takes.
const HERE: AppPlace['system'][] = process.platform === 'win32' ? ['windows'] : ['macos', 'linux']

test.each(HERE)('Should keep the files and the keys of an app in its folder, as on %s', async (system) => {
  const home = await mkdtemp(join(tmpdir(), 'doji-app-'))
  const root = appDataFolder({ system, home, env: {} })
  const folder = join(home, ...IN_HOME[system])
  // Before writing anything: a wrong folder could be anywhere on this disk.
  expect(root).toBe(folder)
  const files = createNodeFiles(root)
  await files.write('state.json', '{}', { flushed: true })
  await files.write('cache/logos/AAPL.img', new Uint8Array([1]), { flushed: false })
  await createNodeSecrets(root)('google').save({})
  expect((await readdir(folder)).sort()).toEqual(['cache', 'google.json', 'state.json'])
  expect(await readdir(join(folder, 'cache', 'logos'))).toEqual(['AAPL.img'])
})
