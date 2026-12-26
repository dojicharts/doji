import type { History } from '../../shared/types'

const sameItem = (a: object, b: object): boolean => {
  const entries = Object.entries(a)
  return entries.length === Object.keys(b).length && entries.every(([key, value]) => (b as Record<string, unknown>)[key] === value)
}

const sameList = (a: object[] | undefined, b: object[] | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((item, index) => sameItem(item, b[index])))

// A refresh usually brings the history already on screen. With its own lists kept, whoever works from the bars, the
// dividends or the splits has nothing to do again; the rest, such as when it was fetched, is that of the new one.
export const keepHistory = (known: History | null, next: History): History => {
  const same = known !== null && sameList(known.bars, next.bars) && sameList(known.dividends, next.dividends) && sameList(known.splits, next.splits)
  if (!same) return next
  return { ...next, bars: known.bars, splits: known.splits, ...(known.dividends ? { dividends: known.dividends } : {}) }
}
