import { type DojiOptions, DEFAULT_APIS, createDoji } from '../../packages/core/createDoji'
import { type AppPlace, appDataFolder } from '../../packages/core/appDataFolder'
import { googleUrlsFrom } from '../../packages/core/googleClient'
import type { Ports } from '../../packages/core/ports'
import type { DesktopApi, DojiClient } from '../../packages/ui/api/client'
import { createInProcessClient } from '../../packages/ui/api/inProcessClient'
import type { PendingWork } from './pendingWork'

export type Launch = {
  system: AppPlace['system']
  home: string
  env: AppPlace['env']
  dataDir: string | null
  offline: boolean
  testHooks: boolean
}

export const dataFolderOf = (launch: Launch): string => launch.dataDir ?? appDataFolder(launch)

export const dojiOptionsFor = (launch: Launch, version: string): DojiOptions => {
  const cut = launch.offline
  return {
    version,
    // Signing in to Google from the app is still to come (#56).
    google: { client: null, urls: googleUrlsFrom({}), redirectUri: '' },
    apis: DEFAULT_APIS,
    offline: { yahoo: cut, telegram: cut, google: cut, twelveData: cut, alphaVantage: cut, finnhub: cut },
    testHooks: launch.testHooks,
    logError: (message, error) => console.error(message, error),
  }
}

// Only what writes is tracked: closing must not wait for a request for Yahoo, which may take up to 8 seconds.
export const openDoji = (ports: Ports, options: DojiOptions, work: PendingWork, desktop?: DesktopApi): { client: DojiClient } => {
  const doji = createDoji(ports, options)
  const client = createInProcessClient(
    {
      api: (request) => (request.method === 'GET' ? doji.api(request) : work.track(doji.api(request))),
      hub: doji.hub,
      alerts: doji.alerts,
    },
    desktop,
  )
  doji.start()
  return { client }
}
