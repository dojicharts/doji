import { mkdir, mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { isMissingSecret } from '../../../packages/core/secrets'
import { createNodeSecrets } from './secrets'

const makeSecrets = async () => {
  const dir = join(await mkdtemp(join(tmpdir(), 'doji-secrets-')), 'data')
  return { dir, secrets: createNodeSecrets(dir) }
}

const modeOf = async (file: string): Promise<number> => (await stat(file)).mode & 0o777

test('Should keep each secret in a file of its own name, as JSON, making the folder', async () => {
  const { dir, secrets } = await makeSecrets()
  await secrets('telegram').save({ token: 't', bot: 'b' })
  await secrets('backup').save({ key: 'k' })
  await secrets('google').save({ email: 'e' })
  expect((await readdir(dir)).sort()).toEqual(['backup.json', 'google.json', 'telegram.json'])
  expect(await readFile(join(dir, 'telegram.json'), 'utf8')).toBe('{"token":"t","bot":"b"}')
  expect(await secrets('backup').load()).toEqual({ key: 'k' })
  expect(await secrets('google').load()).toEqual({ email: 'e' })
})

test('Should let only the owner read the Google session, and leave the other keys with the usual mode', async () => {
  const { dir, secrets } = await makeSecrets()
  for (const name of ['telegram', 'backup', 'google'] as const) await secrets(name).save({})
  await writeFile(join(dir, 'usual'), '')
  const usual = await modeOf(join(dir, 'usual'))
  expect(await modeOf(join(dir, 'google.json'))).toBe(0o600)
  expect(await modeOf(join(dir, 'telegram.json'))).toBe(usual)
  expect(await modeOf(join(dir, 'backup.json'))).toBe(usual)
})

test('Should refuse to load a secret that is not there or cannot be read', async () => {
  const { dir, secrets } = await makeSecrets()
  await expect(secrets('google').load()).rejects.toThrow()
  await secrets('google').save({})
  await writeFile(join(dir, 'google.json'), '{broken')
  await expect(secrets('google').load()).rejects.toThrow(SyntaxError)
})

test('Should tell a secret that is not there from one it cannot read', async () => {
  const { dir, secrets } = await makeSecrets()
  expect(isMissingSecret(await secrets('backup').load().catch((error: unknown) => error))).toBe(true)
  await mkdir(join(dir, 'backup.json'), { recursive: true })
  const unreadable = await secrets('backup').load().catch((error: unknown) => error)
  expect(unreadable).toMatchObject({ code: 'EISDIR' })
  expect(isMissingSecret(unreadable)).toBe(false)
})

test('Should forget a secret, and do nothing when there is none', async () => {
  const { dir, secrets } = await makeSecrets()
  await secrets('telegram').save({})
  await secrets('telegram').clear()
  await secrets('telegram').clear()
  expect(await readdir(dir)).toEqual([])
})
