import { expect, test } from 'vitest'
import type { Quote } from '../shared/types'
import { createBackupQuotes } from './backupQuotes'
import type { QuoteSource } from './provider/backupSource'
import { type ProviderErrorKind, providerError } from './provider/yahoo'

const quoteOf = (symbol: string, price: number): Quote => ({ symbol, price, change: 1, changePercent: 1 })

// As the backup's quotes come out: marked as its own.
const backedUp = (symbol: string, price: number): Quote => ({ ...quoteOf(symbol, price), source: 'Finnhub' })

const setup = () => {
  const asked: string[] = []
  const clock = { ms: Date.parse('2026-11-25T15:00:00Z') }
  const backup: { keyless: boolean; price: number; fails: Record<string, ProviderErrorKind>; left: number } = {
    keyless: false,
    price: 100,
    fails: {},
    left: Number.POSITIVE_INFINITY,
  }
  const source: QuoteSource = {
    name: 'Finnhub',
    ready: async () => !backup.keyless,
    covers: (symbol) => !symbol.includes('.') && !symbol.startsWith('^'),
    quote: async (symbol) => {
      if (backup.left <= 0) throw providerError('rate_limited', 'no requests left')
      backup.left -= 1
      asked.push(symbol)
      const fails = backup.fails[symbol]
      if (fails) throw providerError(fails, 'failed')
      return quoteOf(symbol, backup.price)
    },
  }
  const served = createBackupQuotes({ source, now: () => new Date(clock.ms) })
  const yahooDown = async (): Promise<Quote[]> => {
    throw providerError('unavailable', 'Yahoo is down')
  }
  const yahooUp = async (symbols: string[]) => symbols.map((symbol) => quoteOf(symbol, 1))
  const down = (...symbols: string[]) => served.serve(symbols, yahooDown)
  const up = (...symbols: string[]) => served.serve(symbols, yahooUp)
  const twiceDown = async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) await down('AAPL').catch(() => undefined)
  }
  return { served, down, up, twiceDown, asked, backup, advance: (ms: number) => (clock.ms += ms) }
}

const symbolsFrom = (first: number, count: number): string[] => Array.from({ length: count }, (_, index) => `S${first + index}`)

test('Should leave the backup alone while Yahoo answers', async () => {
  const { up, asked } = setup()
  for (let attempt = 0; attempt < 5; attempt += 1) expect(await up('AAPL')).toEqual([quoteOf('AAPL', 1)])
  expect(asked).toEqual([])
})

test('Should turn to the backup on the third failure of Yahoo in a row', async () => {
  const { down, asked } = setup()
  for (let attempt = 0; attempt < 2; attempt += 1) await expect(down('AAPL')).rejects.toThrow('Yahoo is down')
  expect(asked).toEqual([])
  expect(await down('AAPL')).toEqual([backedUp('AAPL', 100)])
})

test('Should say Yahoo is failing from its third failure in a row, and not for a symbol Yahoo does not know', async () => {
  const { served, down } = setup()
  const unknown = async (): Promise<Quote[]> => {
    throw providerError('not_found', 'unknown')
  }
  expect(served.failing()).toBe(false)
  await down('AAPL').catch(() => undefined)
  await down('AAPL').catch(() => undefined)
  await served.serve(['NOPE'], unknown).catch(() => undefined)
  expect(served.failing()).toBe(false)
  await down('AAPL').catch(() => undefined)
  expect(served.failing()).toBe(true)
})

test('Should stop saying Yahoo is failing at its first good answer', async () => {
  const { served, twiceDown, down, up } = setup()
  await twiceDown()
  await down('AAPL').catch(() => undefined)
  expect(served.failing()).toBe(true)
  await up('AAPL')
  expect(served.failing()).toBe(false)
})

test('Should go back to Yahoo as soon as it answers, and count its failures again from the start', async () => {
  const { down, up, twiceDown, asked } = setup()
  await twiceDown()
  await down('AAPL')
  expect(await up('AAPL')).toEqual([quoteOf('AAPL', 1)])
  await expect(down('AAPL')).rejects.toThrow('Yahoo is down')
  expect(asked).toEqual(['AAPL'])
})

test('Should not count a symbol Yahoo does not know as a failure', async () => {
  const asked: string[] = []
  const source: QuoteSource = {
    name: 'Finnhub',
    ready: async () => true,
    covers: () => true,
    quote: async (symbol) => {
      asked.push(symbol)
      return quoteOf(symbol, 100)
    },
  }
  const served = createBackupQuotes({ source, now: () => new Date('2026-11-25T15:00:00Z') })
  const unknown = async (): Promise<Quote[]> => {
    throw providerError('not_found', 'unknown')
  }
  for (let attempt = 0; attempt < 4; attempt += 1) await expect(served.serve(['ZZZZ'], unknown)).rejects.toMatchObject({ kind: 'not_found' })
  expect(asked).toEqual([])
})

test('Should pass the failure on when there is no key', async () => {
  const { down, twiceDown, backup, asked } = setup()
  backup.keyless = true
  await twiceDown()
  await expect(down('AAPL')).rejects.toThrow('Yahoo is down')
  expect(asked).toEqual([])
})

test('Should drop the backup as soon as its key is gone, whatever it had answered', async () => {
  const { down, twiceDown, backup } = setup()
  await twiceDown()
  await down('AAPL')
  backup.keyless = true
  await expect(down('AAPL')).rejects.toThrow('Yahoo is down')
})

test('Should leave out the symbols the backup does not cover', async () => {
  const { down, twiceDown, asked } = setup()
  await twiceDown()
  expect(await down('AAPL', 'SAN.MC', '^GSPC')).toEqual([backedUp('AAPL', 100)])
  expect(asked).toEqual(['AAPL'])
  await expect(down('SAN.MC')).rejects.toThrow('Yahoo is down')
})

test('Should ask for a symbol again only after a minute', async () => {
  const { down, twiceDown, asked, backup, advance } = setup()
  await twiceDown()
  await down('AAPL')
  backup.price = 101
  advance(59_999)
  expect(await down('AAPL')).toEqual([backedUp('AAPL', 100)])
  advance(1)
  expect(await down('AAPL')).toEqual([backedUp('AAPL', 101)])
  expect(asked).toEqual(['AAPL', 'AAPL'])
})

test('Should ask for fifteen symbols a round, going through a long list from the one that has waited longest', async () => {
  const { down, twiceDown, asked, advance } = setup()
  const list = symbolsFrom(0, 40)
  await twiceDown()
  expect((await down(...list)).map((quote) => quote.symbol)).toEqual(symbolsFrom(0, 15))
  advance(30_000)
  expect(await down(...list)).toHaveLength(30)
  advance(30_000)
  expect(await down(...list)).toHaveLength(40)
  expect(asked).toEqual([...symbolsFrom(0, 15), ...symbolsFrom(15, 15), ...symbolsFrom(30, 10), ...symbolsFrom(0, 5)])
})

test('Should keep the turn of the symbols there were no requests left for', async () => {
  const { down, twiceDown, asked, backup } = setup()
  backup.left = 2
  await twiceDown()
  expect(await down('A', 'B', 'C', 'D')).toHaveLength(2)
  backup.left = 10
  expect(await down('A', 'B', 'C', 'D')).toHaveLength(4)
  expect(asked).toEqual(['A', 'B', 'C', 'D'])
})

test('Should serve a quote for five minutes while the backup cannot renew it, and then give up', async () => {
  const { down, twiceDown, backup, advance } = setup()
  await twiceDown()
  await down('AAPL')
  backup.fails.AAPL = 'unavailable'
  advance(4 * 60_000)
  expect(await down('AAPL')).toEqual([backedUp('AAPL', 100)])
  advance(60_000)
  await expect(down('AAPL')).rejects.toThrow('Yahoo is down')
})

test('Should drop the quote of a symbol the backup no longer has', async () => {
  const { down, twiceDown, backup, advance } = setup()
  await twiceDown()
  await down('AAPL')
  backup.fails.AAPL = 'not_found'
  advance(60_000)
  await expect(down('AAPL')).rejects.toThrow('Yahoo is down')
})

test('Should not ask again at once for a symbol that failed', async () => {
  const { down, twiceDown, backup, asked } = setup()
  backup.fails.AAPL = 'unavailable'
  await twiceDown()
  await expect(down('AAPL')).rejects.toThrow('Yahoo is down')
  await expect(down('AAPL')).rejects.toThrow('Yahoo is down')
  expect(asked).toEqual(['AAPL'])
})

test('Should ask once for a symbol wanted again while its quote is on the way', async () => {
  const { down, twiceDown, asked } = setup()
  await twiceDown()
  const both = await Promise.all([down('AAPL', 'MSFT'), down('msft')])
  expect(both).toEqual([[backedUp('AAPL', 100), backedUp('MSFT', 100)], [backedUp('MSFT', 100)]])
  expect(asked).toEqual(['AAPL', 'MSFT'])
})
