import { BACKUP_SOURCES, type BackupSourceId, type BackupStatus } from '../../shared/backupSources'
import { isMissingSecret } from './secrets'

export type BackupKeyStore = { load: () => Promise<unknown>; save: (data: Saved) => Promise<void>; clear: () => Promise<void> }

export type BackupKeys = {
  status: () => Promise<BackupStatus>
  set: (source: BackupSourceId, key: string) => Promise<BackupStatus>
  clear: (source: BackupSourceId) => Promise<BackupStatus>
  get: (source: BackupSourceId) => Promise<string | null>
}

type Saved = Record<string, unknown>

// Twelve Data's is still `key`, as when it was the only one: an old file keeps working, and so does an older doji.
const FIELDS: Record<BackupSourceId, string> = { twelveData: 'key', alphaVantage: 'alphaVantage', finnhub: 'finnhub' }
const KEY = /^[A-Za-z0-9]{16,64}$/
const ERROR_NAME = 'BackupKeyError'

export const isBackupKeyError = (error: unknown): boolean => error instanceof Error && error.name === ERROR_NAME

// A record that is not there, or that is not JSON.
const holdsNothing = (error: unknown): boolean => isMissingSecret(error) || error instanceof SyntaxError

const savedIn = (data: unknown): Saved => (typeof data === 'object' && data !== null ? (data as Saved) : {})

const keyIn = (saved: Saved, source: BackupSourceId): string | null => {
  const key = saved[FIELDS[source]]
  return typeof key === 'string' && KEY.test(key) ? key : null
}

export const createBackupKeys = (deps: { store: BackupKeyStore; changed: () => void }): BackupKeys => {
  let writing: Promise<unknown> = Promise.resolve()

  const load = async (): Promise<Saved> => savedIn(await deps.store.load().catch(() => null))

  // A file that could not be read may hold keys: writing over it, or removing it, would lose them.
  const loadToWrite = async (): Promise<Saved> =>
    savedIn(
      await deps.store.load().catch((error: unknown) => {
        if (holdsNothing(error)) return null
        throw error
      }),
    )

  const get = async (source: BackupSourceId): Promise<string | null> => keyIn(await load(), source)

  const status = async (): Promise<BackupStatus> => {
    const saved = await load()
    return { sources: BACKUP_SOURCES.map((source) => ({ ...source, configured: keyIn(saved, source.id) !== null })) }
  }

  // One write at a time, each over the file as the one before left it. Without a key left, there is no file.
  const write = (change: (saved: Saved) => Saved): Promise<void> => {
    const written = writing.then(async () => {
      const saved = change(await loadToWrite())
      if (BACKUP_SOURCES.some(({ id }) => keyIn(saved, id) !== null)) await deps.store.save(saved)
      else await deps.store.clear()
      deps.changed()
    })
    writing = written.catch(() => undefined)
    return written
  }

  const set = async (source: BackupSourceId, key: string): Promise<BackupStatus> => {
    const clean = key.trim()
    if (!KEY.test(clean)) throw Object.assign(new Error('invalid_key'), { name: ERROR_NAME })
    await write((saved) => ({ ...saved, [FIELDS[source]]: clean }))
    return status()
  }

  const clear = async (source: BackupSourceId): Promise<BackupStatus> => {
    await write((saved) => Object.fromEntries(Object.entries(saved).filter(([field]) => field !== FIELDS[source])))
    return status()
  }

  return { status, set, clear, get }
}
