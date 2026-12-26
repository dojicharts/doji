import { expect, it, vi } from 'vitest'
import { fallbackLogoUrl, finnhubLogoUrl, isUsableLogo } from '../../packages/core/logoSources'
import { decodeTick } from '../../packages/core/provider/pricing'
import { parseHistory, parseQuotes } from '../../packages/core/provider/yahoo'
import { PERF_ACTIVE, PERF_SYMBOLS, barsFor, createMarket } from './market'

const NOW = Date.parse('2026-06-10T18:00:00Z')
const CHART = 'https://query1.finance.yahoo.com/v8/finance/chart'

const market = () => createMarket({ now: () => NOW })

const jsonOf = (body: unknown): unknown => JSON.parse(body as string)

it('Should give a whole history that core can read, with dividends and the last session on today', () => {
  const history = parseHistory(jsonOf(market().answer(`${CHART}/P001?period1=-2208988800`).body), new Date(NOW).toISOString())

  expect(history.bars).toHaveLength(barsFor('P001'))
  expect(history.bars.at(-1)?.time).toBe('2026-06-10')
  expect(history.dividends?.length).toBeGreaterThan(100)
  expect(history.info.name).toBe('Perf Company P001')
})

it('Should give only the last bars when asked from a date', () => {
  const from = Date.parse('2026-06-01T00:00:00Z') / 1000

  const history = parseHistory(jsonOf(market().answer(`${CHART}/P002?period1=${from}`).body), new Date(NOW).toISOString())

  expect(history.bars.map((bar) => bar.time)).toEqual(['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05', '2026-06-08', '2026-06-09', '2026-06-10'])
})

it('Should give the quotes of the symbols asked for', () => {
  const url = 'https://query1.finance.yahoo.com/v7/finance/spark?symbols=P001,P002&range=1d&interval=1d'

  const quotes = parseQuotes(jsonOf(market().answer(url).body), new Date(NOW))

  expect(quotes.map((quote) => quote.symbol)).toEqual(['P001', 'P002'])
  expect(quotes[0].price).toBeGreaterThan(0)
})

it('Should give the same market for the same seed', () => {
  const url = `${CHART}/P005?period1=-2208988800`

  expect(market().answer(url).body).toBe(market().answer(url).body)
})

it('Should give logos that doji takes', async () => {
  const url = (await finnhubLogoUrl('P003')) as string

  const answer = market().answer(url)

  expect(isUsableLogo(url, { bytes: answer.body as Uint8Array, contentType: answer.type })).toBe(true)
  expect(await fallbackLogoUrl('P003')).not.toBe(url)
})

it('Should send live prices that core can decode, one in five for the active symbol', () => {
  vi.useFakeTimers()
  const simulated = market()
  const symbols: string[] = []
  const stream = simulated.openStream((data) => symbols.push(decodeTick((JSON.parse(data) as { message: string }).message)!.symbol))
  stream.receive(JSON.stringify({ subscribe: PERF_SYMBOLS }))

  simulated.setTicks(40)
  vi.advanceTimersByTime(10_000)

  expect(symbols).toHaveLength(400)
  expect(symbols.filter((symbol) => symbol === PERF_ACTIVE)).toHaveLength(80)

  symbols.length = 0
  simulated.setTicks(40, 'without-active')
  vi.advanceTimersByTime(10_000)

  expect(symbols).toHaveLength(400)
  expect(symbols).not.toContain(PERF_ACTIVE)
  stream.close()
  vi.useRealTimers()
})

it('Should count requests and bytes by kind, and tell which are repeated', () => {
  const simulated = market()
  const url = `${CHART}/P002?period1=-2208988800&period2=1`

  simulated.answer(url)
  simulated.answer(url.replace('period2=1', 'period2=2'))

  expect(simulated.stats().provider['chart-full'].requests).toBe(2)
  expect(simulated.stats().provider['chart-full'].bytes).toBeGreaterThan(1000)
  expect(simulated.stats().repeated).toEqual([[url.replace('period2=1', 'period2=*'), 2]])
})
