import { expect, test } from 'vitest'
import { createTauriYahooSession } from './yahooSession'

const yahoo = (crumb: string) => {
  const asked: { url: string; init: { headers: Record<string, string>; maxRedirections?: number } }[] = []
  const fetch = async (url: string, init: { headers: Record<string, string>; maxRedirections?: number }) => {
    asked.push({ url, init })
    return { status: url.includes('getcrumb') ? 200 : 404, text: async () => crumb }
  }
  return { fetch, asked }
}

test('Should open the session at Yahoo and ask for the word without a cookie of its own', async () => {
  const { fetch, asked } = yahoo('Ab.3/c-d\n')
  expect((await createTauriYahooSession(fetch)()).crumb).toBe('Ab.3/c-d')
  expect(asked).toEqual([
    { url: 'https://fc.yahoo.com', init: { headers: { 'User-Agent': 'Mozilla/5.0' }, maxRedirections: 0 } },
    { url: 'https://query2.finance.yahoo.com/v1/test/getcrumb', init: { headers: { 'User-Agent': 'Mozilla/5.0' } } },
  ])
})

test('Should give no headers, as the platform sends the cookie', async () => {
  expect((await createTauriYahooSession(yahoo('abc').fetch)()).headers).toEqual({})
})

test('Should open no session when what Yahoo gives is not a crumb', async () => {
  await expect(createTauriYahooSession(yahoo('<html>Too Many Requests</html>').fetch)()).rejects.toThrow('no_crumb')
})
