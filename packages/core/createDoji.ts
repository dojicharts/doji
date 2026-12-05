import type { BackupSourceId, YahooStatus } from '../shared/backupSources'
import { resolveLanguage } from '../shared/i18n/languages'
import { tradesOnWeekends } from '../shared/indicatorAlerts'
import { type AlertBus, createAlertBus } from './alertBus'
import { createAlertMonitor, followSaves } from './alertMonitor'
import { createAlertRelay } from './alertRelay'
import { createBackupHistory } from './backupHistory'
import { createBackupKeys } from './backupKey'
import { createBackupQuotes } from './backupQuotes'
import { folder, jsonFile } from './files'
import { createGoogleAuth, googleError } from './googleAuth'
import type { GoogleClient, GoogleUrls } from './googleClient'
import { createDrive } from './googleDrive'
import { googleReturnPage, signInResultIn } from './googleReturnPage'
import { type GoogleSync, createGoogleSync, trackSaves } from './googleSync'
import { createHistoryCache } from './historyCache'
import { type LiveHub, createLiveHub } from './liveHub'
import { LOGO_SOURCES_VERSION, fallbackLogoUrl, finnhubLogoUrl, isUsableLogo } from './logoSources'
import { createImageFetcher, createLogoStore } from './logoStore'
import { createNewsCache } from './newsCache'
import type { GoogleReturn, Ports } from './ports'
import { createAlphaVantage } from './provider/alphaVantage'
import { createEarningsSource } from './provider/earnings'
import { createFinnhub } from './provider/finnhub'
import { createProfileSource } from './provider/profile'
import { createTwelveData } from './provider/twelveData'
import { type DataProvider, createYahooProvider, providerError } from './provider/yahoo'
import { createYahooStream } from './provider/yahooStream'
import { createYahooSummary } from './provider/yahooSummary'
import { createQuoteCache } from './quoteCache'
import { newId, randomBytes } from './random'
import { createApi } from './routes'
import { type LocalStateFile, type StateStore, createStateStore } from './stateStore'
import { createTelegram } from './telegram'
import { createTelegramAlerts, markTold } from './telegramAlerts'
import { createWatchMetrics } from './watchMetrics'

export type DojiOptions = {
  // That of this doji, told to other computers through Drive.
  version: string
  google: {
    client: GoogleClient | null
    urls: GoogleUrls
    redirectUri?: string
  }
  apis: { telegram: string; twelveData: string; alphaVantage: string; finnhub: string }
  // What not to ask: Yahoo (with the logos and the live prices), Telegram, Google and each backup source.
  offline: { yahoo: boolean; telegram: boolean; google: boolean; twelveData: boolean; alphaVantage: boolean; finnhub: boolean }
  // Lets the full test in Chrome give prices of its own and make Yahoo fail.
  testHooks: boolean
  systemLanguages?: () => readonly string[]
  logError: (message: string, error: unknown) => void
}

// Where each of these is asked for, unless a test points it elsewhere.
export const DEFAULT_APIS: DojiOptions['apis'] = {
  telegram: 'https://api.telegram.org',
  twelveData: 'https://api.twelvedata.com',
  alphaVantage: 'https://www.alphavantage.co',
  finnhub: 'https://finnhub.io/api/v1',
}

export type Doji = {
  api: ReturnType<typeof createApi>
  // Live prices and fired alerts, for whatever shows them.
  hub: LiveHub
  alerts: AlertBus
  finishSignIn: GoogleSync['finishSignIn']
  // The page of the result asked for after the return from Google. Null when there is nothing true to show: no such
  // result, or a success while nobody is signed in.
  returnPage: (asked: string | null, languages?: readonly string[]) => Promise<string | null>
  // Begins to watch the alerts and to keep up with Drive.
  start: () => void
}

const fixedReturn = (address: string | undefined): GoogleReturn => ({
  open: async () => {
    if (!address) throw googleError('not_configured')
    return address
  },
  close: () => undefined,
})

const unreachable = async (): Promise<never> => {
  throw new Error('offline')
}

// All of doji but what shows it: the same on every platform, over the ports of each.
export const createDoji = (ports: Ports, options: DojiOptions): Doji => {
  const { files, secrets, clock, http } = ports
  const { offline } = options
  const systemLanguages = options.systemLanguages ?? (() => [new Intl.DateTimeFormat().resolvedOptions().locale])
  const timers = { setTimer: clock.setTimer, clearTimer: clock.clearTimer }
  const today = (): Date => new Date(clock.now())
  const yahooHttp = offline.yahoo ? unreachable : http

  const fetchLogo = createImageFetcher(yahooHttp)

  const yahoo = createYahooProvider({
    fetch: yahooHttp,
    sleep: (ms) => new Promise((done) => clock.setTimer(() => done(), ms)),
    now: today,
  })

  const testYahoo = { down: false, quotesDown: false }

  const provider: DataProvider = options.testHooks
    ? {
        ...yahoo,
        history: async (symbol, fromDate) => {
          if (testYahoo.down) throw providerError('unavailable', 'Yahoo is down for the test')
          return yahoo.history(symbol, fromDate)
        },
        quotes: async (symbols) => {
          if (testYahoo.quotesDown) throw providerError('unavailable', 'Yahoo is down for the test')
          return yahoo.quotes(symbols)
        },
      }
    : yahoo

  const backupKeys = createBackupKeys({ store: secrets('backup'), changed: () => backupHistory.forget() })

  const backupAt = (id: BackupSourceId) => ({
    fetch: offline[id] ? unreachable : http,
    apiUrl: options.apis[id],
    key: () => backupKeys.get(id),
    now: today,
  })

  const backupHistory = createBackupHistory({
    sources: [createTwelveData(backupAt('twelveData')), createAlphaVantage(backupAt('alphaVantage'))],
    now: today,
  })

  const backupQuotes = createBackupQuotes({ source: createFinnhub(backupAt('finnhub')), now: today })

  const quotes = createQuoteCache({ fetch: (symbols) => backupQuotes.serve(symbols, provider.quotes), now: today })

  const yahooStatus = async (): Promise<YahooStatus> => {
    const charts = backupHistory.failing()
    const prices = backupQuotes.failing()
    if (!charts && !prices) return { answering: true, backup: false }
    const keys = (await backupKeys.status()).sources
    const has = (id: BackupSourceId) => keys.some((source) => source.id === id && source.configured)
    return { answering: false, backup: (charts && (has('twelveData') || has('alphaVantage'))) || (prices && has('finnhub')) }
  }

  const stateStore = createStateStore(files, today)

  const telegram = createTelegram({
    fetch: offline.telegram ? unreachable : http,
    apiUrl: options.apis.telegram,
    store: secrets('telegram'),
  })

  const googleHttp = offline.google ? unreachable : http

  const { client, urls } = options.google
  const redirect = ports.googleReturn ?? fixedReturn(options.google.redirectUri)

  const googleSync = createGoogleSync({
    client,
    auth: createGoogleAuth({ client, urls, redirect, fetch: googleHttp, now: clock.now, randomBytes }),
    makeDrive: (token) => createDrive({ fetch: googleHttp, api: urls.api, token }),
    local: stateStore,
    store: secrets('google'),
    base: jsonFile(files, 'google-synced.json'),
    version: options.version,
    onReplaced: (state) => alertMonitor.stateSaved(state),
    now: clock.now,
    ...timers,
  })

  const trackedState = trackSaves(stateStore, { beforeSave: () => googleSync.beforeSave(), saved: () => googleSync.localChanged() })

  const alertBus = createAlertBus()

  const receipt = markTold(stateStore)
  const telegramAlerts = createTelegramAlerts({
    send: telegram.send,
    synced: async () => ['idle', 'syncing'].includes((await googleSync.status()).sync),
    look: googleSync.lookNow,
    history: async () => (await stateStore.read()).alertHistory,
    // Taken to Drive at once: the upload that follows a save is put off by each later one, while the others wait.
    told: async (alert) => {
      if (await receipt(alert)) await googleSync.lookNow()
    },
    now: clock.now,
    setTimer: clock.setTimer,
  })

  const historyCache = createHistoryCache({ provider, files: folder(files, 'cache'), now: today })

  const dailyCloses = async (symbol: string) => {
    const history = await historyCache.get(symbol)
    const last = history.bars.at(-1)
    if (!last) return null
    const days = history.bars.map((bar) => bar.time)
    return { closes: history.bars.map((bar) => bar.close), lastDay: last.time, timezone: history.timezone, everyDay: tradesOnWeekends(days) }
  }

  const alertMonitor = ports.alertWatch
    ? createAlertRelay({
        watch: ports.alertWatch,
        read: trackedState.read,
        save: trackedState.save,
        closes: dailyCloses,
        chat: telegram.chat,
        announce: (alerts) => alertBus.publish(alerts),
        now: today,
        every: clock.every,
      })
    : createAlertMonitor({
        read: trackedState.read,
        save: trackedState.save,
        join: (symbols, send) => liveHub.join(symbols, send),
        quotes: (symbols) => quotes.get(symbols),
        closes: dailyCloses,
        chat: telegram.chat,
        announce: (alerts) => {
          alertBus.publish(alerts)
          telegramAlerts.tell(alerts)
        },
        now: today,
        every: clock.every,
        newId,
      })

  const watchedState: StateStore & Pick<LocalStateFile, 'repair'> = {
    read: async () => {
      googleSync.freshen()
      return trackedState.read()
    },
    save: followSaves(trackedState.save, (state) => alertMonitor.stateSaved(state)),
    repair: async (id) => {
      const repaired = await stateStore.repair(id)
      if (repaired) {
        alertMonitor.stateSaved(await stateStore.read())
        googleSync.localChanged()
      }
      return repaired
    },
  }

  const summary = createYahooSummary({
    fetch: yahooHttp,
    openSession: offline.yahoo ? unreachable : ports.openYahooSession,
  })

  const api = createApi({
    history: historyCache,
    metrics: createWatchMetrics({ history: historyCache, now: today }),
    provider: { ...provider, quotes: quotes.get },
    state: watchedState,
    google: googleSync,
    telegram,
    ...(options.testHooks ? { testPrices: (prices: Record<string, number>) => alertMonitor.check(prices) } : {}),
    news: createNewsCache({ fetchNews: provider.news, now: today }),
    backupKeys,
    backup: backupHistory,
    yahoo: yahooStatus,
    ...(options.testHooks
      ? {
          testYahoo: (outage: { down: boolean; quotesDown: boolean }) => {
            Object.assign(testYahoo, outage)
          },
        }
      : {}),
    profiles: createProfileSource({
      summary,
      now: today,
      store: jsonFile(files, 'cache/profiles.json'),
    }),
    earnings: createEarningsSource({
      summary,
      now: today,
      store: jsonFile(files, 'cache/earnings.json'),
    }),
    logos: createLogoStore({
      sources: [finnhubLogoUrl, provider.logoUrl, fallbackLogoUrl],
      fetchImage: async (url) => {
        const logo = await fetchLogo(url)
        return logo && isUsableLogo(url, logo) ? logo : null
      },
      files: folder(files, 'cache/logos'),
      now: today,
      version: LOGO_SOURCES_VERSION,
    }),
  })

  const liveHub = createLiveHub({ now: clock.now, watch: (symbols) => liveStream?.setSymbols(symbols), ...timers })

  const liveStream = offline.yahoo
    ? null
    : createYahooStream({
        connect: ports.openSocket,
        onTick: liveHub.push,
        onError: (error) => options.logError('Could not read a live price from Yahoo:', error),
        ...timers,
      })

  const returnPage = async (asked: string | null, languages?: readonly string[]): Promise<string | null> => {
    const result = signInResultIn(asked)
    if (result === null) return null
    const account = result === 'ok' ? await googleSync.status() : null
    // An expired sign-in waits to be done again, whether or not that has begun.
    if (account && (account.email === null || account.sync === 'expired' || account.sync === 'waiting')) return null
    // Read as it is kept, without a look at Drive.
    const kept = await stateStore.read().then(
      (state) => ({ theme: state.theme, choice: state.language }),
      () => ({ theme: null, choice: 'system' as const }),
    )
    const language = resolveLanguage(kept.choice, languages?.length ? languages : systemLanguages())
    return googleReturnPage({ result, theme: kept.theme, email: account?.email ?? null, language, linkBack: !ports.googleReturn })
  }

  const start = (): void => {
    alertMonitor.start().catch(() => undefined)
    googleSync.start().catch(() => undefined)
  }

  return { api, hub: liveHub, alerts: alertBus, finishSignIn: googleSync.finishSignIn, returnPage, start }
}
