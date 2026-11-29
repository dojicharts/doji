import { fetch } from '@tauri-apps/plugin-http'
import { createYahooSummary } from '../../../server/provider/yahooSummary'
import { log, setStatus } from './log'

const UA = { 'User-Agent': 'Mozilla/5.0' }
const CRUMB = /^[\w./-]{1,64}$/

export const probeCrumb = async (): Promise<void> => {
  try {
    const cookieAnswer = await fetch('https://fc.yahoo.com', { maxRedirections: 0, headers: UA })
    const visible = cookieAnswer.headers.get('set-cookie') !== null
    const crumbAnswer = await fetch('https://query2.finance.yahoo.com/v1/test/getcrumb', { headers: UA })
    const crumb = (await crumbAnswer.text()).trim()
    const crumbOk = crumbAnswer.status === 200 && CRUMB.test(crumb)
    let summary = 0
    if (crumbOk) {
      const query = new URLSearchParams({ modules: 'price', crumb })
      const answer = await fetch(`https://query2.finance.yahoo.com/v10/finance/quoteSummary/AAPL?${query}`, { headers: UA })
      summary = answer.status
    }
    log(`crumb: fc=${cookieAnswer.status} getcrumb=${crumbAnswer.status} crumb=${crumbOk ? 'ok' : 'no'} quoteSummary=${summary}`)
    log(`set-cookie visible en JS: ${visible ? 'si' : 'no'}`)
    setStatus('s-crumb', `crumb: ${crumbOk ? 'ok' : 'no'}, quoteSummary ${summary}`)
  } catch (error) {
    log(`crumb: FAILED ${(error as Error).message}`)
    setStatus('s-crumb', 'crumb: FALLO')
  }
}

// ¿Sirve createYahooSummary de server/ sin cambios, con el fetch del plugin?
export const probeSummaryReuse = async (): Promise<void> => {
  const summary = createYahooSummary({
    fetch: async (url, init) => {
      const response = await fetch(url, {
        headers: init.headers,
        maxRedirections: init.redirect === 'manual' ? 0 : undefined,
      })
      log(`crumb-reuse: ${new URL(url).host}${new URL(url).pathname} status=${response.status} getSetCookie=${typeof response.headers.getSetCookie}`)
      return response
    },
  })
  try {
    const answer = (await summary.ask('AAPL', 'price')) as { quoteSummary?: { result?: unknown[] } } | null
    log(`crumb-reuse: createYahooSummary sin cambios -> ok, resultados=${answer?.quoteSummary?.result?.length ?? 0}`)
  } catch (error) {
    log(`crumb-reuse: createYahooSummary sin cambios -> FALLA ${(error as Error).message}`)
  }
}
