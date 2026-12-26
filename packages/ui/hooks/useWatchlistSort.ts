import { useEffect, useState } from 'react'
import type { ListItem, Quote, SortColumn, WatchlistSort } from '../../shared/types'
import { type SortData, type SortExtras, hasDataFor, inOrder, orderOf, sortAfterClick, sortItems } from '../domain/watchlistSort'

type Wanted = {
  listId: string
  // 'list', or 'all:<conditions>' while a filter shows every watchlist: an edited filter is another view.
  view: string
  // Every row and those that pass the filters, both in the order of the user.
  items: ListItem[]
  visible: ListItem[]
  sort: WatchlistSort | null
  quotes: Record<string, Quote>
  extras: SortExtras
  loaded: SortData
  onSort: (sort: WatchlistSort | null) => void
}

type Frozen = { key: string; orders: Record<string, string[]> }

const keyOf = (listId: string, sort: WatchlistSort): string => `${listId}|${sort.column}|${sort.direction}`

const frozenWith = (frozen: Frozen | null, key: string, view: string, order: string[]): Frozen => ({
  key,
  orders: { ...(frozen?.key === key ? frozen.orders : {}), [view]: order },
})

// Only the order of the list outlives its view: a filter over every watchlist sorts again each time it is put back.
const left = (other: string, view: string): boolean => other !== 'list' && other !== view

const without = (frozen: Frozen, view: string): Frozen => ({
  key: frozen.key,
  orders: Object.fromEntries(Object.entries(frozen.orders).filter(([other]) => !left(other, view))),
})

// The rows are placed when the header is clicked, or once when the data of a list arrives, and then stay where they are.
export const useWatchlistSort = ({ listId, view, items, visible, sort, quotes, extras, loaded, onSort }: Wanted) => {
  const [frozen, setFrozen] = useState<Frozen | null>(null)
  const key = sort ? keyOf(listId, sort) : ''
  const order = frozen?.key === key ? frozen.orders[view] : undefined
  const shown = order ? inOrder(visible, order) : sortItems(visible, quotes, sort, extras)

  useEffect(() => {
    if (frozen && Object.keys(frozen.orders).some((other) => left(other, view))) setFrozen((last) => last && without(last, view))
    if (order) {
      // A symbol that leaves the list loses its place, so it goes to the end if it comes back.
      const here = new Set(orderOf(items))
      const kept = order.filter((symbol) => here.has(symbol))
      if (kept.length < order.length) setFrozen((last) => frozenWith(last, key, view, kept))
    } else if (sort && hasDataFor(sort.column, loaded)) {
      setFrozen((last) => frozenWith(last, key, view, orderOf(sortItems(items, quotes, sort, extras))))
    } else if (frozen && frozen.key !== key) {
      setFrozen(null)
    }
  })

  const sortBy = (column: SortColumn): void => {
    const next = sortAfterClick(sort, column, shown, quotes, extras)
    // Without the data of the column there is no order to keep yet: it is taken when the data arrives.
    if (next && hasDataFor(next.column, loaded)) {
      setFrozen((last) => frozenWith(last, keyOf(listId, next), view, orderOf(sortItems(items, quotes, next, extras))))
    } else setFrozen(null)
    onSort(next)
  }

  return { shown, sortBy }
}
