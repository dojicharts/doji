import type { OpenYahooSession } from '../../../packages/core/ports'
import { YAHOO_HEADERS } from '../../../packages/core/provider/yahoo'
import { readCrumb } from '../../../packages/core/provider/yahooSummary'

export type CookieFetch = (
  url: string,
  init: { headers: Record<string, string>; redirect?: 'manual' },
) => Promise<{ status: number; headers: { getSetCookie: () => string[] }; text: () => Promise<string> }>

const COOKIE_URL = 'https://fc.yahoo.com'

// Node keeps no cookies, so the session reads the one Yahoo sets and hands it over to be sent with each request.
export const createNodeYahooSession =
  (fetch: CookieFetch): OpenYahooSession =>
  async () => {
    const answer = await fetch(COOKIE_URL, { headers: YAHOO_HEADERS, redirect: 'manual' })
    const cookie = answer.headers
      .getSetCookie()
      .map((line) => line.split(';')[0].trim())
      .find((pair) => pair.startsWith('A3='))
    if (!cookie) throw new Error('no_cookie')
    const headers = { Cookie: cookie }
    return { crumb: await readCrumb(fetch, headers), headers }
  }
