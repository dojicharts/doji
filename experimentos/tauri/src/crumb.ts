import { fetch } from '@tauri-apps/plugin-http'
import { createYahooSummary, readCrumb } from '../../../packages/core/provider/yahooSummary'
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

// ¿Sirve createYahooSummary de packages/core con el fetch del plugin y la sesión del tarro de cookies nativo?
export const probeSummaryReuse = async (): Promise<void> => {
  const summary = createYahooSummary({
    fetch: async (url, init) => {
      const response = await fetch(url, { headers: init.headers })
      log(`crumb-reuse: ${new URL(url).host}${new URL(url).pathname} status=${response.status}`)
      return response
    },
    openSession: async () => {
      await fetch('https://fc.yahoo.com', { maxRedirections: 0, headers: UA })
      return { crumb: await readCrumb(fetch, {}), headers: {} }
    },
  })
  try {
    const answer = (await summary.ask('AAPL', 'price')) as { quoteSummary?: { result?: unknown[] } } | null
    log(`crumb-reuse: createYahooSummary -> ok, resultados=${answer?.quoteSummary?.result?.length ?? 0}`)
  } catch (error) {
    log(`crumb-reuse: createYahooSummary -> FALLA ${(error as Error).message}`)
  }
}
