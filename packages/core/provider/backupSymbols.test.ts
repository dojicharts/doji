import { expect, test } from 'vitest'
import { marketSymbol } from './backupSymbols'

test('Should tell US stocks, currency pairs and crypto apart', () => {
  expect(marketSymbol('AAPL')).toEqual({ kind: 'us', ticker: 'AAPL' })
  expect(marketSymbol(' brk-b ')).toEqual({ kind: 'us', ticker: 'BRK-B' })
  expect(marketSymbol('EURGBP=X')).toEqual({ kind: 'pair', from: 'EUR', to: 'GBP' })
  expect(marketSymbol('JPY=X')).toEqual({ kind: 'pair', from: 'USD', to: 'JPY' })
  expect(marketSymbol('BTC-EUR')).toEqual({ kind: 'crypto', base: 'BTC', quote: 'EUR' })
})

test('Should know nothing about other exchanges, indices and futures', () => {
  for (const symbol of ['SAN.MC', '7203.T', '^GSPC', 'ES=F', 'DX-Y.NYB', '']) expect(marketSymbol(symbol)).toBeNull()
})
