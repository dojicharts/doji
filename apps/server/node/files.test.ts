import { mkdir, mkdtemp, readFile, readdir, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { folder, jsonFile } from '../../../packages/core/files'
import { createNodeFiles } from './files'

const makeFiles = async () => {
  const root = await mkdtemp(join(tmpdir(), 'doji-files-'))
  return { root, files: createNodeFiles(root) }
}

test('Should read nothing where there is no file and list nothing where there is no folder', async () => {
  const { files } = await makeFiles()
  expect(await files.readText('state.json')).toBeNull()
  expect(await files.readBytes('cache/logos/AAPL.img')).toBeNull()
  expect(await files.changedAt('state.json')).toBeNull()
  expect(await files.list('cache')).toEqual([])
})

test('Should write texts and bytes, making the folders they need and leaving nothing behind', async () => {
  const { root, files } = await makeFiles()
  await files.write('cache/AAPL.json', 'añil', { flushed: false })
  await files.write('cache/logos/AAPL.img', new Uint8Array([0, 200, 255]), { flushed: false })
  await files.write('deep/er/state.json', 'kept', { flushed: true })
  expect(await readFile(join(root, 'cache', 'AAPL.json'), 'utf8')).toBe('añil')
  expect(await files.readText('cache/AAPL.json')).toBe('añil')
  expect([...((await files.readBytes('cache/logos/AAPL.img')) ?? [])]).toEqual([0, 200, 255])
  expect(await files.readText('deep/er/state.json')).toBe('kept')
  expect((await files.list('cache')).sort()).toEqual(['AAPL.json', 'logos'])
  expect(await files.list('cache/logos')).toEqual(['AAPL.img'])
  expect((await files.list('')).sort()).toEqual(['cache', 'deep'])
  expect(await readdir(join(root, 'deep', 'er'))).toEqual(['state.json'])
})

test('Should put a new content in the place of the old one', async () => {
  const { root, files } = await makeFiles()
  for (const flushed of [true, false]) {
    await files.write('state.json', 'a first and long content', { flushed })
    await files.write('state.json', 'short', { flushed })
    expect(await readdir(root)).toEqual(['state.json'])
    expect(await files.readText('state.json')).toBe('short')
  }
})

test('Should copy a file byte for byte', async () => {
  const { root, files } = await makeFiles()
  const bytes = Buffer.from([0x7b, 0xff, 0xfe, 0x00, 0x41])
  await writeFile(join(root, 'state.json'), bytes)
  await files.copy('state.json', 'state.json.corrupt-1')
  expect(await readFile(join(root, 'state.json.corrupt-1'))).toEqual(bytes)
  await expect(files.copy('missing.json', 'other.json')).rejects.toThrow()
})

test('Should say when a file was last written', async () => {
  const { root, files } = await makeFiles()
  await files.write('state.json', 'x', { flushed: true })
  const then = new Date('2026-11-20T10:00:00Z')
  await utimes(join(root, 'state.json'), then, then)
  expect(await files.changedAt('state.json')).toBe(then.getTime())
  expect(await files.changedAt('state.json')).toBe((await stat(join(root, 'state.json'))).mtimeMs)
})

test('Should remove a file, and do nothing when it is gone already', async () => {
  const { files } = await makeFiles()
  await files.write('google.json', 'x', { flushed: true })
  await files.remove('google.json')
  await files.remove('google.json')
  expect(await files.readText('google.json')).toBeNull()
})

test('Should fail on what is there but cannot be used as asked', async () => {
  const { root, files } = await makeFiles()
  await mkdir(join(root, 'state.json'))
  await writeFile(join(root, 'taken'), 'a file, not a folder')
  await expect(files.readText('state.json')).rejects.toThrow()
  await expect(files.readBytes('state.json')).rejects.toThrow()
  await expect(files.remove('state.json')).rejects.toThrow()
  await expect(files.list('taken')).rejects.toThrow()
  await expect(files.write('taken/state.json', 'x', { flushed: false })).rejects.toThrow()
})

test('Should keep the files of a folder under their own names', async () => {
  const { root, files } = await makeFiles()
  const logos = folder(folder(files, 'cache'), 'logos')
  await logos.write('AAPL.img', 'logo', { flushed: false })
  await logos.copy('AAPL.img', 'KO.img')
  expect((await logos.list('')).sort()).toEqual(['AAPL.img', 'KO.img'])
  expect(await logos.readText('KO.img')).toBe('logo')
  expect([...((await logos.readBytes('KO.img')) ?? [])]).toEqual([...Buffer.from('logo')])
  expect(await logos.changedAt('KO.img')).toBeGreaterThan(0)
  await logos.remove('KO.img')
  expect(await readdir(join(root, 'cache', 'logos'))).toEqual(['AAPL.img'])
  expect(await folder(files, 'cache').list('')).toEqual(['logos'])
})

test('Should keep a value as JSON in a file, refusing to load one that is not there or cannot be read', async () => {
  const { root, files } = await makeFiles()
  const kept = jsonFile(files, 'cache/earnings.json')
  await expect(kept.load()).rejects.toThrow()
  await kept.save({ AAPL: { at: 1 } })
  expect(await readFile(join(root, 'cache', 'earnings.json'), 'utf8')).toBe('{"AAPL":{"at":1}}')
  expect(await kept.load()).toEqual({ AAPL: { at: 1 } })
  await files.write('cache/earnings.json', '{broken', { flushed: true })
  await expect(kept.load()).rejects.toThrow(SyntaxError)
  await kept.clear()
  await kept.clear()
  await expect(kept.load()).rejects.toThrow()
})
