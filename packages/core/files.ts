import type { Files } from './ports'

export type JsonFile = { load: () => Promise<unknown>; save: (data: unknown) => Promise<void>; clear: () => Promise<void> }

// The files of one folder, under names of their own.
export const folder = (files: Files, name: string): Files => {
  const inside = (entry: string): string => (entry ? `${name}/${entry}` : name)
  return {
    readText: (entry) => files.readText(inside(entry)),
    readBytes: (entry) => files.readBytes(inside(entry)),
    write: (entry, content, how) => files.write(inside(entry), content, how),
    copy: (from, to) => files.copy(inside(from), inside(to)),
    remove: (entry) => files.remove(inside(entry)),
    list: (entry) => files.list(inside(entry)),
    changedAt: (entry) => files.changedAt(inside(entry)),
  }
}

export const jsonFile = (files: Files, name: string): JsonFile => ({
  // A missing file is refused like one that cannot be read: whoever loads it decides what that means.
  load: async () => {
    const text = await files.readText(name)
    if (text === null) throw new Error(`There is no file ${name}`)
    return JSON.parse(text)
  },
  save: (data) => files.write(name, JSON.stringify(data), { flushed: true }),
  clear: () => files.remove(name),
})
