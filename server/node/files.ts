import { copyFile, mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Files } from '../../packages/core/ports'
import { removeFile } from '../serverEnv'
import { writeAtomic } from './atomicWrite'

const isMissing = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === 'ENOENT'

const unlessMissing = <Found, Missing>(work: Promise<Found>, missing: Missing): Promise<Found | Missing> =>
  work.catch((error: unknown) => {
    if (isMissing(error)) return missing
    throw error
  })

export const createNodeFiles = (root: string): Files => {
  const pathOf = (name: string): string => join(root, ...name.split('/'))

  return {
    readText: (name) => unlessMissing(readFile(pathOf(name), 'utf8'), null),
    readBytes: (name) => unlessMissing(readFile(pathOf(name)), null),
    write: async (name, content, { flushed }) => {
      const file = pathOf(name)
      await mkdir(dirname(file), { recursive: true })
      if (flushed) {
        await writeAtomic(file, content)
        return
      }
      await writeFile(`${file}.tmp`, content)
      await rename(`${file}.tmp`, file)
    },
    copy: (from, to) => copyFile(pathOf(from), pathOf(to)),
    remove: (name) => removeFile(pathOf(name)),
    list: (folder) => unlessMissing(readdir(pathOf(folder)), []),
    changedAt: (name) => unlessMissing(stat(pathOf(name)).then(({ mtimeMs }) => mtimeMs), null),
  }
}
