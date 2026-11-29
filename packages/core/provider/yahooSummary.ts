import type { OpenYahooSession, YahooSession } from '../ports'
import { YAHOO_HEADERS } from './yahoo'

export type SummaryFetch = (
  url: string,
  init: { headers: Record<string, string> },
) => Promise<{ status: number; text: () => Promise<string> }>

export type YahooSummary = { ask: (symbol: string, modules: string) => Promise<unknown | null> }

const CRUMB_URL = 'https://query2.finance.yahoo.com/v1/test/getcrumb'
const SUMMARY_URL = 'https://query2.finance.yahoo.com/v10/finance/quoteSummary'
const REFUSED = [401, 403]
const CRUMB = /^[\w./-]{1,64}$/

// The word Yahoo gives to whoever sends its cookie: in `headers`, unless the platform sends it by itself.
export const readCrumb = async (fetch: SummaryFetch, headers: Record<string, string>): Promise<string> => {
  const crumb = (await (await fetch(CRUMB_URL, { headers: { ...YAHOO_HEADERS, ...headers } })).text()).trim()
  if (!CRUMB.test(crumb)) throw new Error('no_crumb')
  return crumb
}

export const createYahooSummary = (deps: { fetch: SummaryFetch; openSession: OpenYahooSession }): YahooSummary => {
  let session: Promise<YahooSession> | null = null

  const currentSession = (): Promise<YahooSession> => {
    session ??= deps.openSession().catch((error: unknown) => {
      session = null
      throw error
    })
    return session
  }

  const ask = async (symbol: string, modules: string, retry = true): Promise<unknown | null> => {
    const used = currentSession()
    const { crumb, headers } = await used
    const query = new URLSearchParams({ modules, crumb })
    const answer = await deps.fetch(`${SUMMARY_URL}/${encodeURIComponent(symbol)}?${query}`, {
      headers: { ...YAHOO_HEADERS, ...headers },
    })
    if (REFUSED.includes(answer.status) && retry) {
      if (session === used) session = null
      return ask(symbol, modules, false)
    }
    if (answer.status === 404) return null
    if (answer.status !== 200) throw new Error(`status_${answer.status}`)
    return JSON.parse(await answer.text())
  }

  return { ask: (symbol, modules) => ask(symbol, modules) }
}
