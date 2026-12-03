import type { OpenYahooSession } from '../../../packages/core/ports'
import { YAHOO_HEADERS } from '../../../packages/core/provider/yahoo'
import { readCrumb } from '../../../packages/core/provider/yahooSummary'

type SessionFetch = (
  url: string,
  init: { headers: Record<string, string>; maxRedirections?: number },
) => Promise<{ status: number; text: () => Promise<string> }>

const COOKIE_URL = 'https://fc.yahoo.com'

// The HTTP plugin keeps Yahoo's cookie in its own jar, across launches, and sends it by itself: it drops a Cookie header
// set by hand (docs/desktop/prueba-tauri.md). So the session only visits Yahoo, whose answer does not matter (a 404), and
// asks for the word with no headers of its own.
export const createTauriYahooSession =
  (fetch: SessionFetch): OpenYahooSession =>
  async () => {
    await fetch(COOKIE_URL, { headers: YAHOO_HEADERS, maxRedirections: 0 })
    return { crumb: await readCrumb(fetch, {}), headers: {} }
  }
