import { expect, test } from 'vitest'
import type { Bar, History } from '../shared/types'
import { createBackupHistory } from './backupHistory'
import type { HistorySource } from './provider/backupSource'
import { type ProviderErrorKind, providerError } from './provider/yahoo'

const bar = (time: string, close = 2): Bar => ({ time, open: close, high: close + 1, low: close - 1, close, volume: 1 })

const historyOf = (over: Partial<History> = {}): History => ({
  info: { symbol: 'AAPL', name: 'Apple', exchange: 'NASDAQ' },
  bars: [bar('2026-11-24')],
  splits: [],
  fetchedAt: 'x',
  stale: false,
  ...over,
})

type Fake = {
  depth?: HistorySource['depth']
  keyless?: boolean
  fails?: ProviderErrorKind
  history?: Partial<History>
}

const setup = (...fakes: [string, Fake][]) => {
  const asked: string[] = []
  const clock = { ms: Date.parse('2026-11-25T12:00:00Z') }
  const sources = (fakes.length > 0 ? fakes : ([['Twelve Data', {}]] as [string, Fake][])).map(
    ([name, fake]): HistorySource => ({
      name,
      depth: fake.depth ?? 'full',
      keepMs: 15 * 60_000,
      retryMs: 60_000,
      ready: async () => !fake.keyless,
      history: async (symbol) => {
        asked.push(`${name} ${symbol}`)
        if (fake.fails) throw providerError(fake.fails, 'failed')
        return historyOf({ info: { symbol, name: symbol, exchange: '' }, source: name, ...fake.history })
      },
    }),
  )
  const served = createBackupHistory({ sources, now: () => new Date(clock.ms) })
  const fakeOf = (name: string) => fakes.find(([known]) => known === name)?.[1] as Fake
  return { served, asked, fakeOf, advance: (ms: number) => (clock.ms += ms) }
}

const stale = async () => historyOf({ stale: true })
const down = async (): Promise<History> => {
  throw providerError('unavailable', 'down')
}

// Brings the count of failures to where the next one goes to the backups.
const twiceDown = async (served: ReturnType<typeof setup>['served']) => {
  for (let attempt = 0; attempt < 2; attempt += 1) await served.serve('SPY', down).catch(() => undefined)
}

const saved = historyOf({
  info: { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' },
  bars: [bar('2026-11-18', 10), bar('2026-11-19', 11), bar('2026-11-20', 12)],
  splits: [{ date: '2020-08-31', numerator: 4, denominator: 1 }],
  dividends: [{ date: '2026-11-09', amount: 0.26 }],
  fetchedAt: '2026-11-20T21:00:00.000Z',
  tradedAt: 1,
  timezone: 'America/New_York',
  currency: 'USD',
  stale: true,
})

const recentBars = [bar('2026-11-19', 11), bar('2026-11-20', 12.01), bar('2026-11-23', 13), bar('2026-11-24', 14)]

test('Should serve Yahoo while it answers', async () => {
  const { served, asked } = setup()
  const answer = await served.serve('AAPL', async () => historyOf())
  expect(answer.source).toBeUndefined()
  expect(answer.pricedAt).toBeUndefined()
  expect(asked).toEqual([])
})

test('Should turn to the backup after three failures of Yahoo in a row', async () => {
  const { served, asked } = setup()
  expect((await served.serve('AAPL', stale)).stale).toBe(true)
  await expect(served.serve('MSFT', down)).rejects.toMatchObject({ kind: 'unavailable' })
  const third = await served.serve('AAPL', stale)
  expect(third.source).toBe('Twelve Data')
  expect(asked).toEqual(['Twelve Data AAPL'])
})

test('Should say Yahoo is failing from its third failure in a row, and not for a symbol Yahoo does not know', async () => {
  const { served } = setup()
  const unknown = async (): Promise<History> => {
    throw providerError('not_found', 'unknown')
  }
  expect(served.failing()).toBe(false)
  await served.serve('SPY', down).catch(() => undefined)
  await served.serve('SPY', down).catch(() => undefined)
  await served.serve('NOPE', unknown).catch(() => undefined)
  expect(served.failing()).toBe(false)
  await served.serve('SPY', down).catch(() => undefined)
  expect(served.failing()).toBe(true)
})

test('Should stop saying Yahoo is failing at its first good answer', async () => {
  const { served } = setup()
  await twiceDown(served)
  await served.serve('SPY', down).catch(() => undefined)
  expect(served.failing()).toBe(true)
  await served.serve('SPY', async () => historyOf())
  expect(served.failing()).toBe(false)
})

test('Should go back to Yahoo once it answers again', async () => {
  const { served, asked } = setup()
  await served.serve('AAPL', stale)
  await served.serve('AAPL', stale)
  await served.serve('AAPL', stale)
  expect((await served.serve('AAPL', async () => historyOf())).source).toBeUndefined()
  expect((await served.serve('AAPL', stale)).stale).toBe(true)
  expect(asked).toEqual(['Twelve Data AAPL'])
})

test('Should keep what the backup gave for as long as the source says', async () => {
  const { served, asked, advance } = setup()
  for (let attempt = 0; attempt < 4; attempt += 1) await served.serve('AAPL', stale)
  advance(10 * 60_000)
  await served.serve('AAPL', stale)
  expect(asked).toEqual(['Twelve Data AAPL'])
  advance(6 * 60_000)
  await served.serve('AAPL', stale)
  expect(asked).toEqual(['Twelve Data AAPL', 'Twelve Data AAPL'])
})

test('Should not count an unknown symbol as a failure and keep what Yahoo had when the backup fails too', async () => {
  const { served } = setup(['Twelve Data', { fails: 'unavailable' }])
  const unknown = async (): Promise<History> => {
    throw providerError('not_found', 'no such symbol')
  }
  for (let attempt = 0; attempt < 3; attempt += 1) await expect(served.serve('ZZZZ', unknown)).rejects.toMatchObject({ kind: 'not_found' })
  for (let attempt = 0; attempt < 3; attempt += 1) await served.serve('AAPL', stale)
  expect((await served.serve('AAPL', stale)).stale).toBe(true)
  await expect(served.serve('MSFT', down)).rejects.toMatchObject({ kind: 'unavailable' })
})

test('Should ask the backup once for a symbol requested again while its answer is on the way', async () => {
  const { served, asked } = setup()
  await served.serve('MSFT', stale)
  await served.serve('MSFT', stale)
  const both = await Promise.all([served.serve('AAPL', stale), served.serve('aapl', stale)])
  expect(both.map((history) => history.source)).toEqual(['Twelve Data', 'Twelve Data'])
  expect(asked).toEqual(['Twelve Data AAPL'])
})

test('Should ask the sources in their order and stop at the first that answers', async () => {
  const { served, asked } = setup(['Twelve Data', {}], ['Alpha Vantage', {}])
  await twiceDown(served)
  expect((await served.serve('AAPL', down)).source).toBe('Twelve Data')
  expect(asked).toEqual(['Twelve Data AAPL'])
})

test('Should move on to the next source when one has no key', async () => {
  const { served, asked } = setup(['Twelve Data', { keyless: true }], ['Alpha Vantage', {}])
  await twiceDown(served)
  expect((await served.serve('AAPL', down)).source).toBe('Alpha Vantage')
  expect(asked).toEqual(['Alpha Vantage AAPL'])
})

test('Should move on to the next source when one fails, has no requests left or does not cover the symbol', async () => {
  for (const fails of ['unavailable', 'rate_limited', 'not_found'] as const) {
    const { served, asked } = setup(['Twelve Data', { fails }], ['Alpha Vantage', {}])
    await twiceDown(served)
    asked.length = 0
    expect((await served.serve('AAPL', down)).source).toBe('Alpha Vantage')
    expect(asked).toEqual(['Twelve Data AAPL', 'Alpha Vantage AAPL'])
  }
})

test('Should say what Yahoo said when no source can answer', async () => {
  const { served } = setup(['Twelve Data', { fails: 'unavailable' }], ['Alpha Vantage', { fails: 'not_found' }])
  await twiceDown(served)
  await expect(served.serve('AAPL', down)).rejects.toMatchObject({ kind: 'unavailable', message: 'down' })
})

test('Should not repeat a failed ask before the source allows it', async () => {
  const { served, asked, advance } = setup(['Twelve Data', { fails: 'unavailable' }])
  await twiceDown(served)
  asked.length = 0
  await served.serve('AAPL', stale)
  advance(59_999)
  await served.serve('AAPL', stale)
  expect(asked).toEqual(['Twelve Data AAPL'])
  advance(1)
  await served.serve('AAPL', stale)
  expect(asked).toHaveLength(2)
})

test('Should not ask again soon for a symbol a source does not cover', async () => {
  const { served, asked, advance } = setup(['Twelve Data', { fails: 'not_found' }])
  await twiceDown(served)
  asked.length = 0
  await served.serve('AAPL', stale)
  advance(14 * 60_000)
  await served.serve('AAPL', stale)
  expect(asked).toHaveLength(1)
})

test('Should try again at once after a source had no requests left', async () => {
  const { served, asked, fakeOf } = setup(['Twelve Data', { fails: 'rate_limited' }])
  await twiceDown(served)
  asked.length = 0
  await served.serve('AAPL', stale)
  fakeOf('Twelve Data').fails = undefined
  expect((await served.serve('AAPL', stale)).source).toBe('Twelve Data')
  expect(asked).toHaveLength(2)
})

test('Should take an answer without prices as a failure', async () => {
  const { served } = setup(['Twelve Data', { history: { bars: [] } }], ['Alpha Vantage', {}])
  await twiceDown(served)
  expect((await served.serve('AAPL', down)).source).toBe('Alpha Vantage')
})

test('Should drop a source as soon as its key is gone, whatever it had answered', async () => {
  const { served, fakeOf } = setup(['Twelve Data', {}])
  await twiceDown(served)
  expect((await served.serve('AAPL', stale)).source).toBe('Twelve Data')
  fakeOf('Twelve Data').keyless = true
  expect((await served.serve('AAPL', stale)).source).toBeUndefined()
})

test('Should ask again once told to forget', async () => {
  const { served, asked, fakeOf } = setup(['Twelve Data', { fails: 'unavailable' }])
  await twiceDown(served)
  asked.length = 0
  await served.serve('AAPL', stale)
  fakeOf('Twelve Data').fails = undefined
  served.forget()
  expect((await served.serve('AAPL', stale)).source).toBe('Twelve Data')
  expect(asked).toHaveLength(2)
})

test('Should not keep an answer that was on its way when told to forget', async () => {
  const answers: (() => void)[] = []
  const slow: HistorySource = {
    name: 'Twelve Data',
    depth: 'full',
    keepMs: 15 * 60_000,
    retryMs: 60_000,
    ready: async () => true,
    history: () => new Promise((_done, fail) => answers.push(() => fail(providerError('unavailable', 'old key')))),
  }
  const served = createBackupHistory({ sources: [slow], now: () => new Date('2026-11-25T12:00:00Z') })
  await twiceDown(served)
  const first = served.serve('AAPL', stale)
  await expect.poll(() => answers.length).toBe(1)
  served.forget()
  answers[0]()
  await first
  const second = served.serve('AAPL', stale)
  await expect.poll(() => answers.length).toBe(2)
  answers[1]()
  await second
})

test("Should say a backup's prices are as on its last day when nothing is saved", async () => {
  const { served } = setup(['Twelve Data', { history: { bars: recentBars } }])
  await twiceDown(served)
  const answer = await served.serve('AAPL', down)
  expect(answer).toMatchObject({ source: 'Twelve Data', splits: [], pricedAt: '2026-11-24' })
})

test('Should give a whole history the splits and dividends of the saved one', async () => {
  const { served } = setup(['Twelve Data', { history: { bars: recentBars, currency: 'USD' } }])
  await twiceDown(served)
  const answer = await served.serve('AAPL', async () => saved)
  expect(answer).toMatchObject({
    source: 'Twelve Data',
    stale: false,
    splits: saved.splits,
    dividends: saved.dividends,
    pricedAt: '2026-11-24',
  })
  expect(answer.bars).toEqual(recentBars)
  expect(answer.sourceFrom).toBeUndefined()
})

test('Should carry a saved history on with the recent bars of a source', async () => {
  const { served } = setup(['Alpha Vantage', { depth: 'recent', history: { bars: recentBars, fetchedAt: 'now' } }])
  await twiceDown(served)
  const answer = await served.serve('AAPL', async () => saved)
  expect(answer.bars).toEqual([bar('2026-11-18', 10), bar('2026-11-19', 11), ...recentBars.slice(1)])
  expect(answer).toMatchObject({
    info: saved.info,
    timezone: 'America/New_York',
    splits: saved.splits,
    dividends: saved.dividends,
    source: 'Alpha Vantage',
    sourceFrom: '2026-11-20',
    fetchedAt: 'now',
    stale: false,
    pricedAt: '2026-11-24',
  })
  expect(answer.tradedAt).toBeUndefined()
  expect(saved.bars).toHaveLength(3)
})

test('Should keep the stale answer when the recent bars do not agree with the saved ones, as after a split', async () => {
  const split = [bar('2026-11-19', 2.75), bar('2026-11-20', 3), bar('2026-11-23', 3.25)]
  const { served, asked } = setup(['Alpha Vantage', { depth: 'recent', history: { bars: split } }])
  await twiceDown(served)
  asked.length = 0
  expect(await served.serve('AAPL', async () => saved)).toEqual(saved)
  expect(await served.serve('AAPL', async () => saved)).toEqual(saved)
  expect(asked).toEqual(['Alpha Vantage AAPL'])
})

// Weekly steps back from the last saved day, enough to reach well before the days that are compared.
const longSaved = historyOf({ ...saved, bars: [bar('2026-09-01', 10), bar('2026-09-02', 10), bar('2026-11-09', 11), ...saved.bars] })

test('Should join recent bars that only differ long before the last saved day, as after an old split', async () => {
  const raw = [bar('2026-09-01', 40), bar('2026-09-02', 40), bar('2026-11-09', 11), ...recentBars]
  const { served } = setup(['Alpha Vantage', { depth: 'recent', history: { bars: raw } }])
  await twiceDown(served)
  const answer = await served.serve('AAPL', async () => longSaved)
  expect(answer).toMatchObject({ source: 'Alpha Vantage', stale: false })
  expect(answer.bars).toEqual([...longSaved.bars.slice(0, -1), ...recentBars.slice(1)])
})

test('Should keep the stale answer when any of the last ten days before the saved end differs', async () => {
  for (const day of ['2026-11-10', '2026-11-19']) {
    const history = { ...longSaved, bars: [bar('2026-11-10', 11), ...saved.bars].sort((a, b) => a.time.localeCompare(b.time)) }
    const bars = [...history.bars.filter((known) => known.time !== day), bar(day, 44), bar('2026-11-23', 13)]
    const { served } = setup(['Alpha Vantage', { depth: 'recent', history: { bars } }])
    await twiceDown(served)
    expect(await served.serve('AAPL', async () => history)).toEqual(history)
  }
})

test('Should keep the stale answer when the recent bars leave a gap or bring nothing new', async () => {
  for (const bars of [[bar('2026-11-23', 13), bar('2026-11-24', 14)], [bar('2026-11-19', 11), bar('2026-11-20', 12)]]) {
    const { served } = setup(['Alpha Vantage', { depth: 'recent', history: { bars } }])
    await twiceDown(served)
    expect(await served.serve('AAPL', async () => saved)).toEqual(saved)
  }
})

test('Should go on to the next source when recent bars cannot be joined', async () => {
  const { served } = setup(['Alpha Vantage', { depth: 'recent', history: { bars: [bar('2026-11-23', 13)] } }], ['Other', {}])
  await twiceDown(served)
  expect((await served.serve('AAPL', async () => saved)).source).toBe('Other')
})

test('Should serve the recent bars alone when nothing is saved', async () => {
  const { served } = setup(['Alpha Vantage', { depth: 'recent', history: { bars: recentBars } }])
  await twiceDown(served)
  const answer = await served.serve('AAPL', down)
  expect(answer).toMatchObject({ bars: recentBars, source: 'Alpha Vantage', stale: false, splits: [], pricedAt: '2026-11-24' })
  expect(answer.sourceFrom).toBeUndefined()
})

test('Should not say the bars carry on saved ones when the recent bars replace them all', async () => {
  const { served } = setup(['Alpha Vantage', { depth: 'recent', history: { bars: recentBars } }])
  await twiceDown(served)
  const answer = await served.serve('AAPL', async () => historyOf({ bars: [bar('2026-11-20', 12)], stale: true }))
  expect(answer.source).toBe('Alpha Vantage')
  expect(answer.sourceFrom).toBeUndefined()
})
