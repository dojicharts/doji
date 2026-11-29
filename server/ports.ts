// What the logic needs from the platform it runs on. server/node/ gives each one for Node.

// Names are relative to the folder doji keeps its files in, with "/" between folders.
export type Files = {
  // Null when there is no such file, as for readBytes.
  readText: (name: string) => Promise<string | null>
  readBytes: (name: string) => Promise<Uint8Array | null>
  // Makes the folders it needs. Whoever reads sees the old content or the new, never half of it. A flushed write is on
  // disk before it takes the old one's place.
  write: (name: string, content: string | Uint8Array, how: { flushed: boolean }) => Promise<void>
  // Byte for byte.
  copy: (from: string, to: string) => Promise<void>
  // A file that is missing is removed already.
  remove: (name: string) => Promise<void>
  // The names in a folder, "" for the top one. None when there is no such folder.
  list: (folder: string) => Promise<string[]>
  // When the file was last written, in milliseconds. Null when there is none.
  changedAt: (name: string) => Promise<number | null>
}

export type SecretName = 'telegram' | 'backup' | 'google'

export type SecretRecord = {
  // Rejects when there is none or it cannot be read: an unreadable record must not pass for a sign-out.
  load: () => Promise<unknown>
  save: (value: unknown) => Promise<void>
  // A record that is missing is cleared already.
  clear: () => Promise<void>
}

// Keys and sessions, each kept apart from the settings and from the other files.
export type Secrets = (name: SecretName) => SecretRecord
