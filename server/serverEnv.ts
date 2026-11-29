import { unlink } from 'node:fs/promises'

const isMissing = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === 'ENOENT'

export const HOST = '127.0.0.1'

export const DEFAULT_PORT = 4780

export const serverPort = (env: Record<string, string | undefined>): number => Number(env.PORT || DEFAULT_PORT)

export const testHooksOn = (env: Record<string, string | undefined>): boolean => env.DOJI_TEST_HOOKS === '1'

// DOJI_OFFLINE cuts off Yahoo, and also Telegram and Google unless their address was changed for a test.
export const offlineFrom = (env: Record<string, string | undefined>): { yahoo: boolean; telegram: boolean; google: boolean } => ({
  yahoo: Boolean(env.DOJI_OFFLINE),
  telegram: Boolean(env.DOJI_OFFLINE && !env.DOJI_TELEGRAM_API),
  google: Boolean(env.DOJI_OFFLINE && !env.DOJI_GOOGLE_API),
})

export const removeFile = async (file: string, remove: (file: string) => Promise<void> = unlink): Promise<void> => {
  try {
    await remove(file)
  } catch (error) {
    if (!isMissing(error)) throw error
  }
}
