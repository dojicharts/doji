import { resolve } from 'node:path'
import type { DojiOptions } from '../../packages/core/createDoji'

export const HOST = '127.0.0.1'

export const DEFAULT_PORT = 4780

export const serverPort = (env: Record<string, string | undefined>): number => Number(env.PORT || DEFAULT_PORT)

export const testHooksOn = (env: Record<string, string | undefined>): boolean => env.DOJI_TEST_HOOKS === '1'

// The doji of the repo keeps its data under the folder it runs from, not where the apps do (appDataFolder).
export const dataDirFrom = (env: Record<string, string | undefined>): string => resolve(env.DOJI_DATA_DIR ?? 'data')

// DOJI_OFFLINE cuts off Yahoo, and also Telegram, Google and the backup sources unless their address was changed for a
// test.
export const offlineFrom = (env: Record<string, string | undefined>): DojiOptions['offline'] => {
  const cutUnless = (address: string | undefined): boolean => Boolean(env.DOJI_OFFLINE && !address)
  return {
    yahoo: Boolean(env.DOJI_OFFLINE),
    telegram: cutUnless(env.DOJI_TELEGRAM_API),
    google: cutUnless(env.DOJI_GOOGLE_API),
    twelveData: cutUnless(env.DOJI_TWELVE_API),
    alphaVantage: cutUnless(env.DOJI_ALPHA_VANTAGE_API),
    finnhub: cutUnless(env.DOJI_FINNHUB_API),
  }
}
