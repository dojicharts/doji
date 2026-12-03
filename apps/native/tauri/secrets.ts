import type { Secrets } from '../../../packages/core/ports'
import { missingSecret } from '../../../packages/core/secrets'
import { type Invoke, asError, isMissing } from './failure'

export const createTauriSecrets =
  (invoke: Invoke): Secrets =>
  (name) => ({
    load: async () => {
      const text = await invoke<string>('secret_load', { name }).catch((error: unknown) => {
        throw isMissing(error) ? missingSecret(name) : asError(error)
      })
      return JSON.parse(text)
    },
    save: (value) =>
      invoke<void>('secret_save', { name, text: JSON.stringify(value) }).catch((error: unknown) => {
        throw asError(error)
      }),
    clear: () =>
      invoke<void>('secret_clear', { name }).catch((error: unknown) => {
        throw asError(error)
      }),
  })
