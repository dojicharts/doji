import { expect, test } from 'vitest'
import { createAlphaVantage, parseAlphaSeries } from './alphaVantage'

const KEY = 'abcdef0123456789'
const AT = '2026-11-25T01:00:00.000Z'

const row = (close: number, volume?: string) => ({
  '1. open': String(close - 1),
  '2. high': String(close + 2),
  '3. low': String(close - 2),
  '4. close': String(close),
  ...(volume === undefined ? {} : { '5. volume': volume }),
})

const stocks = {
  'Meta Data': { '1. Information': 'Daily Prices (open, high, low, close) and Volumes' },
  'Time Series (Daily)': { '2026-11-24': row(354, '40235897'), '2026-11-23': row(349, '1000') },
}

const today = () => new Date(AT)

const answering = (body: unknown, now: () => Date = today) => {
  const asked: string[] = []
  const alpha = createAlphaVantage({
    fetch: async (url) => {
      asked.push(url)
      return { status: 200, text: async () => JSON.stringify(body) }
    },
    apiUrl: 'https://www.alphavantage.co',
    key: async () => KEY,
    now,
  })
  return { alpha, asked }
}

test('Should ask each market for its daily series, never for more than the free plan gives', async () => {
  const clock = { ms: Date.parse('2026-11-25T00:00:00Z') }
  const { alpha, asked } = answering(stocks, () => new Date(clock.ms))
  for (const symbol of ['AAPL', 'EURUSD=X', 'JPY=X', 'BTC-EUR']) {
    await alpha.history(symbol)
    clock.ms += 2000
  }
  const base = 'https://www.alphavantage.co/query?function='
  expect(asked).toEqual([
    `${base}TIME_SERIES_DAILY&symbol=AAPL&apikey=${KEY}`,
    `${base}FX_DAILY&from_symbol=EUR&to_symbol=USD&apikey=${KEY}`,
    `${base}FX_DAILY&from_symbol=USD&to_symbol=JPY&apikey=${KEY}`,
    `${base}DIGITAL_CURRENCY_DAILY&symbol=BTC&market=EUR&apikey=${KEY}`,
  ])
  expect(asked.join()).not.toContain('outputsize')
})

test('Should read the daily bars of a stock oldest first, as recent ones without splits', async () => {
  const history = await answering(stocks).alpha.history('AAPL')
  expect(history.bars).toEqual([
    { time: '2026-11-23', open: 348, high: 351, low: 347, close: 349, volume: 1000 },
    { time: '2026-11-24', open: 353, high: 356, low: 352, close: 354, volume: 40235897 },
  ])
  expect(history).toMatchObject({ info: { symbol: 'AAPL', name: 'AAPL' }, currency: 'USD', splits: [], stale: false, source: 'Alpha Vantage' })
  expect(answering(stocks).alpha.depth).toBe('recent')
})

test('Should read the series of a currency pair, without volume, and of a crypto', () => {
  const pair = parseAlphaSeries({ 'Time Series FX (Daily)': { '2026-11-24': row(2) } }, 'EURUSD=X', 'USD', AT)
  expect(pair.bars).toEqual([{ time: '2026-11-24', open: 1, high: 4, low: 0, close: 2, volume: 0 }])
  expect(pair).toMatchObject({ currency: 'USD', fetchedAt: AT })
  const crypto = parseAlphaSeries({ 'Time Series (Digital Currency Daily)': { '2026-11-24': row(90000, '12.5') } }, 'BTC-EUR', 'EUR', AT)
  expect(crypto.bars).toEqual([{ time: '2026-11-24', open: 89999, high: 90002, low: 89998, close: 90000, volume: 12.5 }])
  expect(crypto.currency).toBe('EUR')
})

test('Should drop the rows it cannot read', () => {
  const series = {
    '2026-11-24': row(10),
    '2026-11-23': { ...row(10), '4. close': '' },
    '2026-11-22': { ...row(10), '1. open': 'x' },
    '2026-11-21': null,
    'not a day': row(10),
  }
  expect(parseAlphaSeries({ 'Time Series (Daily)': series }, 'AAPL', 'USD', AT).bars.map((bar) => bar.time)).toEqual(['2026-11-24'])
})

test('Should ask nothing for what it does not cover, including share classes', async () => {
  const { alpha, asked } = answering(stocks)
  for (const symbol of ['SAN.MC', '^GSPC', 'ES=F', 'BRK-B']) await expect(alpha.history(symbol)).rejects.toMatchObject({ kind: 'not_found' })
  expect(asked).toEqual([])
})

test('Should tell an unknown symbol from a refusal, which comes with a good status', async () => {
  const failureOf = async (body: unknown) => (await answering(body).alpha.history('AAPL').catch((error: unknown) => error)) as Error
  expect(await failureOf({ 'Error Message': 'Invalid API call.' })).toMatchObject({ kind: 'not_found' })
  for (const body of [{ Information: 'rate limit' }, { Note: 'slow down' }, {}, null, { 'Time Series (Daily)': {} }]) {
    expect(await failureOf(body)).toMatchObject({ kind: 'unavailable' })
  }
})

test('Should keep the key and what the provider says out of its errors', async () => {
  const said = `Thank you ${KEY}, our standard API rate limit is 25 requests per day.`
  const error = (await answering({ Information: said }).alpha.history('AAPL').catch((thrown: unknown) => thrown)) as Error
  expect(error.message).not.toContain(KEY)
  expect(error.message).not.toContain('Thank you')
})

test('Should send no more than twenty five requests in a day', async () => {
  const clock = { ms: Date.parse('2026-11-25T00:00:00Z') }
  const { alpha, asked } = answering(stocks, () => new Date(clock.ms))
  for (let request = 0; request < 25; request += 1) {
    await alpha.history('AAPL')
    clock.ms += 60_000
  }
  await expect(alpha.history('AAPL')).rejects.toMatchObject({ kind: 'rate_limited' })
  expect(asked).toHaveLength(25)
  clock.ms = Date.parse('2026-11-26T00:00:00Z')
  await alpha.history('AAPL')
  expect(asked).toHaveLength(26)
})

test('Should send one of two requests asked at once, and the other once a second has gone by', async () => {
  const clock = { ms: Date.parse('2026-11-25T00:00:00Z') }
  const { alpha, asked } = answering(stocks, () => new Date(clock.ms))
  const both = await Promise.allSettled([alpha.history('AAPL'), alpha.history('MSFT')])
  expect(both.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected'])
  expect(both.find((one) => one.status === 'rejected')).toMatchObject({ reason: { kind: 'rate_limited' } })
  clock.ms += 1199
  await expect(alpha.history('MSFT')).rejects.toMatchObject({ kind: 'rate_limited' })
  expect(asked).toHaveLength(1)
  clock.ms += 1
  await alpha.history('MSFT')
  expect(asked).toHaveLength(2)
})

test('Should be ready only with a key, and ask nothing without one', async () => {
  const asked: string[] = []
  const keyless = createAlphaVantage({
    fetch: async (url) => {
      asked.push(url)
      return { status: 200, text: async () => '{}' }
    },
    apiUrl: 'x',
    key: async () => null,
    now: today,
  })
  expect(await keyless.ready()).toBe(false)
  await expect(keyless.history('AAPL')).rejects.toMatchObject({ kind: 'unavailable' })
  expect(asked).toEqual([])
  expect(await answering(stocks).alpha.ready()).toBe(true)
})
