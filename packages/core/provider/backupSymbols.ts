// What a Yahoo symbol stands for, for the backup sources: each then names it its own way. `ticker` is Yahoo's (BRK-B).
export type MarketSymbol =
  | { kind: 'us'; ticker: string }
  | { kind: 'pair'; from: string; to: string }
  | { kind: 'crypto'; base: string; quote: string }

const CRYPTO = /^([A-Z0-9]{2,10})-([A-Z]{3,4})$/
const PAIR = /^([A-Z]{3})([A-Z]{3})?=X$/
const PLAIN = /^[A-Z]{1,6}(-[A-Z])?$/

// Null for the markets the backups do not cover here: other exchanges, indices and futures.
export const marketSymbol = (symbol: string): MarketSymbol | null => {
  const upper = symbol.trim().toUpperCase()
  const pair = PAIR.exec(upper)
  if (pair) return pair[2] ? { kind: 'pair', from: pair[1], to: pair[2] } : { kind: 'pair', from: 'USD', to: pair[1] }
  const crypto = CRYPTO.exec(upper)
  if (crypto) return { kind: 'crypto', base: crypto[1], quote: crypto[2] }
  return PLAIN.test(upper) ? { kind: 'us', ticker: upper } : null
}
