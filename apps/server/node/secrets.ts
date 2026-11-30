import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SecretName, Secrets } from '../../../packages/core/ports'
import { missingSecret } from '../../../packages/core/secrets'
import { writeAtomic } from './atomicWrite'
import { isMissing, removeFile } from './removeFile'

// The Google session is for its owner alone to read. The other keys keep the mode every file of doji has.
const MODES: Partial<Record<SecretName, number>> = { google: 0o600 }

export const createNodeSecrets =
  (dataDir: string): Secrets =>
  (name) => {
    const file = join(dataDir, `${name}.json`)
    return {
      load: async () => {
        const text = await readFile(file, 'utf8').catch((error: unknown) => {
          throw isMissing(error) ? missingSecret(name) : error
        })
        return JSON.parse(text)
      },
      save: async (value) => {
        await mkdir(dataDir, { recursive: true })
        await writeAtomic(file, JSON.stringify(value), MODES[name])
      },
      clear: () => removeFile(file),
    }
  }
