import { expect, test } from 'vitest'
import { type CookieFetch, createNodeYahooSession } from './yahooSession'

const yahoo = (cookies: string[], crumb: string) => {
  const asked: { url: string; headers: Record<string, string>; redirect?: string }[] = []
  const fetch: CookieFetch = async (url, init) => {
    asked.push({ url, ...init })
    return { status: 200, headers: { getSetCookie: () => cookies }, text: async () => crumb }
  }
  return { fetch, asked }
}

test('Should take the cookie Yahoo sets, without following where it sends, and ask for the crumb with it', async () => {
  const { fetch, asked } = yahoo(['B=1; Path=/', 'A3=d=abc&S=x; Max-Age=31557600; HttpOnly'], 'Ab.3/c-d\n')
  expect(await createNodeYahooSession(fetch)()).toEqual({ crumb: 'Ab.3/c-d', headers: { Cookie: 'A3=d=abc&S=x' } })
  expect(asked).toEqual([
    { url: 'https://fc.yahoo.com', headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'manual' },
    {
      url: 'https://query2.finance.yahoo.com/v1/test/getcrumb',
      headers: { 'User-Agent': 'Mozilla/5.0', Cookie: 'A3=d=abc&S=x' },
    },
  ])
})

test('Should open no session when Yahoo sets no cookie of its own, and ask for nothing else', async () => {
  const { fetch, asked } = yahoo(['B=1; Path=/'], 'abc')
  await expect(createNodeYahooSession(fetch)()).rejects.toThrow('no_cookie')
  expect(asked).toHaveLength(1)
})

test('Should open no session when what Yahoo gives is not a crumb', async () => {
  const { fetch } = yahoo(['A3=abc'], '<html>Too Many Requests</html>')
  await expect(createNodeYahooSession(fetch)()).rejects.toThrow('no_crumb')
})
