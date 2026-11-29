import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SecretName, Secrets } from '../../packages/core/ports'
import { writeAtomic } from './atomicWrite'
import { removeFile } from './removeFile'

// The Google session is for its owner alone to read. The other keys keep the mode every file of doji has.
const MODES: Partial<Record<SecretName, number>> = { google: 0o600 }

export const createNodeSecrets =
  (dataDir: string): Secrets =>
  (name) => {
    const file = join(dataDir, `${name}.json`)
    return {
      load: async () => JSON.parse(await readFile(file, 'utf8')),
      save: async (value) => {
        await mkdir(dataDir, { recursive: true })
        await writeAtomic(file, JSON.stringify(value), MODES[name])
      },
      clear: () => removeFile(file),
    }
  }
