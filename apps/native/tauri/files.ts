import type { Files } from '../../../packages/core/ports'
import { type Invoke, asError, isMissing } from './failure'

const unlessMissing = async <Found, Missing>(work: Promise<Found>, missing: Missing): Promise<Found | Missing> => {
  try {
    return await work
  } catch (error) {
    if (isMissing(error)) return missing
    throw asError(error)
  }
}

const orFail = async <Result>(work: Promise<Result>): Promise<Result> => {
  try {
    return await work
  } catch (error) {
    throw asError(error)
  }
}

export const createTauriFiles = (invoke: Invoke): Files => {
  const read = (name: string): Promise<Uint8Array | null> =>
    unlessMissing(
      invoke<ArrayBuffer>('files_read', { name }).then((bytes) => new Uint8Array(bytes)),
      null,
    )

  return {
    readBytes: read,
    readText: async (name) => {
      const bytes = await read(name)
      return bytes === null ? null : new TextDecoder().decode(bytes)
    },
    // Bytes go as an array: only the logos are binary, and they are small.
    write: (name, content, { flushed }) =>
      orFail(
        invoke<void>('files_write', { name, content: typeof content === 'string' ? content : Array.from(content), flushed }),
      ),
    copy: (from, to) => orFail(invoke<void>('files_copy', { from, to })),
    remove: (name) => orFail(invoke<void>('files_remove', { name })),
    list: (folder) => orFail(invoke<string[]>('files_list', { folder })),
    changedAt: (name) => orFail(invoke<number | null>('files_changed_at', { name })),
  }
}
