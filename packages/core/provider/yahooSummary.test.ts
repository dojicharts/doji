import { expect, test } from 'vitest'
import { createNodeYahooSession } from '../../../apps/server/node/yahooSession'
import { createYahooSummary, readCrumb } from './yahooSummary'

const CRUMB_OK = 'abcdefghijk'

test('Should open only one new session when two requests are refused with the same old one', async () => {
  let cookies = 0
  const fetch = async (url: string, init?: { headers?: Record<string, string> }) => {
    const reply = (status: number, body = '', setCookie: string[] = []) => ({
      status,
      headers: { getSetCookie: () => setCookie },
      text: async () => body,
    })
    if (url.includes('fc.yahoo.com')) {
      cookies += 1
      return reply(404, '', [`A3=session${cookies}; Path=/`])
    }
    if (url.includes('getcrumb')) return reply(200, CRUMB_OK)
    const cookie = init?.headers?.Cookie ?? ''
    return cookie === 'A3=session1' ? reply(401) : reply(200, '{"quoteSummary":{"result":[]}}')
  }
  const summary = createYahooSummary({ fetch: fetch as never, openSession: createNodeYahooSession(fetch as never) })
  await Promise.all([summary.ask('KO', 'price'), summary.ask('PEP', 'price')])
  expect(cookies).toBe(2)
})

const answering = (status: number, body: string) => {
  const asked: { url: string; headers: Record<string, string> }[] = []
  const fetch = async (url: string, init: { headers: Record<string, string> }) => {
    asked.push({ url, headers: init.headers })
    return { status, text: async () => body }
  }
  return { fetch, asked }
}

test('Should send no cookie for a session that carries none, as where the platform keeps them', async () => {
  const { fetch, asked } = answering(200, '{"quoteSummary":{"result":[]}}')
  const summary = createYahooSummary({ fetch, openSession: async () => ({ crumb: CRUMB_OK, headers: {} }) })
  expect(await summary.ask('KO', 'price')).toEqual({ quoteSummary: { result: [] } })
  expect(asked).toEqual([
    {
      url: `https://query2.finance.yahoo.com/v10/finance/quoteSummary/KO?modules=price&crumb=${CRUMB_OK}`,
      headers: { 'User-Agent': 'Mozilla/5.0' },
    },
  ])
})

test('Should read the crumb Yahoo gives and refuse what is not one', async () => {
  const given = answering(200, ` ${CRUMB_OK}\n`)
  expect(await readCrumb(given.fetch, {})).toBe(CRUMB_OK)
  expect(given.asked).toEqual([{ url: 'https://query2.finance.yahoo.com/v1/test/getcrumb', headers: { 'User-Agent': 'Mozilla/5.0' } }])
  await expect(readCrumb(answering(429, 'Too Many Requests').fetch, {})).rejects.toThrow('no_crumb')
  await expect(readCrumb(answering(200, '').fetch, {})).rejects.toThrow('no_crumb')
})

test('Should open a session again after one could not be opened', async () => {
  let attempts = 0
  const { fetch } = answering(200, '{}')
  const summary = createYahooSummary({
    fetch,
    openSession: async () => {
      attempts += 1
      if (attempts === 1) throw new Error('offline')
      return { crumb: CRUMB_OK, headers: {} }
    },
  })
  await expect(summary.ask('KO', 'price')).rejects.toThrow('offline')
  expect(await summary.ask('KO', 'price')).toEqual({})
  expect(attempts).toBe(2)
})
