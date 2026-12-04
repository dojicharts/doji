import { type DojiOptions, DEFAULT_APIS, createDoji } from '../../packages/core/createDoji'
import { type AppPlace, appDataFolder } from '../../packages/core/appDataFolder'
import { googleClientFrom, googleUrlsFrom } from '../../packages/core/googleClient'
import { type SignInResult, failedResultOf } from '../../packages/core/googleReturnPage'
import type { Ports } from '../../packages/core/ports'
import type { DesktopApi, DojiClient } from '../../packages/ui/api/client'
import { createInProcessClient } from '../../packages/ui/api/inProcessClient'
import { systemLanguages } from '../../packages/ui/i18n/formats'
import type { AskDoji } from './aiApps'
import type { PendingWork } from './pendingWork'

export type Launch = {
  system: AppPlace['system']
  home: string
  env: AppPlace['env']
  dataDir: string | null
  offline: boolean
  testHooks: boolean
  googleApi: string | null
}

export const dataFolderOf = (launch: Launch): string => launch.dataDir ?? appDataFolder(launch)

export const dojiOptionsFor = (launch: Launch, version: string): DojiOptions => {
  const cut = launch.offline
  const fakeGoogle = launch.googleApi ? { DOJI_GOOGLE_API: launch.googleApi } : {}
  return {
    version,
    google: { client: googleClientFrom({}), urls: googleUrlsFrom(fakeGoogle) },
    apis: DEFAULT_APIS,
    offline: { yahoo: cut, telegram: cut, google: cut && !launch.googleApi, twelveData: cut, alphaVantage: cut, finnhub: cut },
    testHooks: launch.testHooks,
    systemLanguages,
    logError: (message, error) => console.error(message, error),
  }
}

export type GoogleAnswer = { result: SignInResult; page: string }

// Only what writes is tracked: closing must not wait for a request for Yahoo, which may take up to 8 seconds.
export const openDoji = (
  ports: Ports,
  options: DojiOptions,
  work: PendingWork,
  desktop?: DesktopApi,
): { client: DojiClient; answerGoogle: (query: URLSearchParams) => Promise<GoogleAnswer>; askDoji: AskDoji } => {
  const doji = createDoji(ports, options)
  // The interface and the AI apps ask through the same door, so what the AI saves is waited for on closing too.
  const askDoji: AskDoji = (request) => (request.method === 'GET' ? doji.api(request) : work.track(doji.api(request)))
  const heard = new Set<() => void>()
  const onGoogleReturn = (hear: () => void): (() => void) => {
    heard.add(hear)
    return () => {
      heard.delete(hear)
    }
  }
  const client = createInProcessClient(
    {
      api: askDoji,
      hub: doji.hub,
      alerts: doji.alerts,
    },
    desktop ? { ...desktop, onGoogleReturn } : undefined,
  )
  const answerGoogle = async (query: URLSearchParams): Promise<GoogleAnswer> => {
    let result: SignInResult = 'ok'
    try {
      await doji.finishSignIn(query)
    } catch (error) {
      result = failedResultOf(error)
    }
    let page = await doji.returnPage(result)
    if (page === null) {
      result = 'expired'
      page = await doji.returnPage(result)
    }
    heard.forEach((hear) => hear())
    return { result, page: page ?? '' }
  }
  doji.start()
  return { client, answerGoogle, askDoji }
}
