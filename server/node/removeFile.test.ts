import { expect, test } from 'vitest'
import { removeFile } from './removeFile'

test('Should remove a file and take a missing one as already removed', async () => {
  const removed: string[] = []
  await removeFile('a.json', async (file) => {
    removed.push(file)
  })
  expect(removed).toEqual(['a.json'])
  const missing = Object.assign(new Error('gone'), { code: 'ENOENT' })
  await expect(
    removeFile('b.json', async () => {
      throw missing
    }),
  ).resolves.toBeUndefined()
})

test('Should report any other failure to remove a file', async () => {
  const denied = Object.assign(new Error('denied'), { code: 'EACCES' })
  await expect(
    removeFile('c.json', async () => {
      throw denied
    }),
  ).rejects.toBe(denied)
})
