import { expect, test } from 'vitest'
import { createFinnhub } from './finnhub'

const KEY = 'abcdef0123456789'
const answer = { c: 210, d: 99, dp: 99, h: 212, l: 205, o: 206, pc: 200, t: 1_764_000_000 }

const setup = (body: unknown = answer, status = 200) => {
  const asked: string[] = []
  const clock = { ms: Date.parse('2026-11-25T15:00:00Z') }
  const finnhub = createFinnhub({
    fetch: async (url) => {
      asked.push(url)
      return { status, text: async () => JSON.stringify(body) }
    },
    apiUrl: 'https://finnhub.io/api/v1',
    key: async () => KEY,
    now: () => new Date(clock.ms),
  })
  const sent = async (times: number) => {
    const before = asked.length
    await Promise.all(Array.from({ length: times }, () => finnhub.quote('AAPL').catch(() => undefined)))
    return asked.length - before
  }
  return { finnhub, asked, clock, sent }
}

test('Should ask for a share class with a dot and give the quote under the symbol of doji', async () => {
  const { finnhub, asked } = setup()
  expect(await finnhub.quote('BRK-B')).toMatchObject({ symbol: 'BRK-B', price: 210 })
  expect(asked).toEqual([`https://finnhub.io/api/v1/quote?symbol=BRK.B&token=${KEY}`])
})

test('Should work the change of the day out from the previous close, in dollars and New York time', async () => {
  expect(await setup().finnhub.quote('AAPL')).toEqual({
    symbol: 'AAPL',
    price: 210,
    change: 10,
    changePercent: 5,
    time: 1_764_000_000_000,
    timezone: 'America/New_York',
    currency: 'USD',
  })
})

test('Should give no time when Finnhub gives none', async () => {
  expect(await setup({ ...answer, t: 0 }).finnhub.quote('AAPL')).not.toHaveProperty('time')
  expect(await setup({ c: 210, pc: 200 }).finnhub.quote('AAPL')).not.toHaveProperty('time')
})

test('Should take zeros as a symbol it has no price for', async () => {
  for (const body of [{ c: 0, d: null, dp: null, pc: 0, t: 0 }, { ...answer, c: 0 }, { ...answer, pc: 0 }, {}, null]) {
    await expect(setup(body).finnhub.quote('AAPL')).rejects.toMatchObject({ kind: 'not_found' })
  }
})

test('Should cover only the US market and ask nothing for the rest', async () => {
  const { finnhub, asked } = setup()
  expect(['AAPL', 'BRK-B'].filter(finnhub.covers)).toEqual(['AAPL', 'BRK-B'])
  for (const symbol of ['SAN.MC', '^GSPC', 'ES=F', 'EURUSD=X', 'BTC-USD']) {
    expect(finnhub.covers(symbol)).toBe(false)
    await expect(finnhub.quote(symbol)).rejects.toMatchObject({ kind: 'not_found' })
  }
  expect(asked).toEqual([])
})

test('Should never send more than twenty requests in a second nor fifty in a minute', async () => {
  const { clock, sent } = setup()
  expect(await sent(30)).toBe(20)
  clock.ms += 999
  expect(await sent(30)).toBe(0)
  clock.ms += 1
  expect(await sent(30)).toBe(20)
  clock.ms += 1000
  expect(await sent(30)).toBe(10)
  clock.ms += 1000
  expect(await sent(30)).toBe(0)
  clock.ms += 57_000
  expect(await sent(30)).toBe(20)
})

test('Should send nothing for a minute after Finnhub says it has had too many requests', async () => {
  const { finnhub, asked, clock } = setup({}, 429)
  await expect(finnhub.quote('AAPL')).rejects.toMatchObject({ kind: 'rate_limited' })
  clock.ms += 59_999
  await expect(finnhub.quote('MSFT')).rejects.toMatchObject({ kind: 'rate_limited' })
  expect(asked).toHaveLength(1)
  clock.ms += 1
  await expect(finnhub.quote('MSFT')).rejects.toMatchObject({ kind: 'rate_limited' })
  expect(asked).toHaveLength(2)
})

test('Should fail as unavailable when the key is not accepted, without saying the key', async () => {
  for (const status of [401, 403]) {
    const error = (await setup({ error: `Invalid API key ${KEY}` }, status).finnhub.quote('AAPL').catch((thrown: unknown) => thrown)) as Error
    expect(error).toMatchObject({ kind: 'unavailable' })
    expect(error.message).not.toContain(KEY)
  }
})

test('Should be ready only with a key', async () => {
  expect(await setup().finnhub.ready()).toBe(true)
  const now = () => new Date('2026-11-25T15:00:00Z')
  const keyless = createFinnhub({ fetch: async () => ({ status: 200, text: async () => '{}' }), apiUrl: 'x', key: async () => null, now })
  expect(await keyless.ready()).toBe(false)
  await expect(keyless.quote('AAPL')).rejects.toMatchObject({ kind: 'unavailable' })
})
