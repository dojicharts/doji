import { unlink } from 'node:fs/promises'

export const isMissing = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === 'ENOENT'

export const removeFile = async (file: string, remove: (file: string) => Promise<void> = unlink): Promise<void> => {
  try {
    await remove(file)
  } catch (error) {
    if (!isMissing(error)) throw error
  }
}
