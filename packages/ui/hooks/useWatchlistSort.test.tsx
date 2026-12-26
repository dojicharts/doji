import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import type { SymbolMetrics } from '../../shared/symbolMetrics'
import type { ListItem, Quote, SortColumn, WatchlistSort } from '../../shared/types'
import { useQuotes } from './useQuotes'
import { useWatchlistSort } from './useWatchlistSort'

const item = (symbol: string): ListItem => ({ symbol, name: symbol, exchange: 'NYSE' })
const section = (id: string): ListItem => ({ kind: 'section', id, title: id })

const quotesOf = (changes: Record<string, number>): Record<string, Quote> =>
  Object.fromEntries(Object.entries(changes).map(([symbol, changePercent]) => [symbol, { symbol, price: 10, change: 0, changePercent }]))

const metricsOf = (strengths: Record<string, number>): Record<string, SymbolMetrics> =>
  Object.fromEntries(
    Object.entries(strengths).map(([symbol, rsi]) => [
      symbol,
      { rsi, fromHighPercent: -1, volumeRatio: 1, level: null, changePercent: 0, vsSma50Percent: 0, vsSma200Percent: 0 },
    ]),
  )

const DESC: WatchlistSort = { column: 'change', direction: 'desc' }
const ASC: WatchlistSort = { column: 'change', direction: 'asc' }

const EVERYTHING = { quotes: true, metrics: true, earnings: true }

type Given = {
  listId: string
  view: string
  items: ListItem[]
  visible: ListItem[]
  quotes: Record<string, Quote>
  metrics: Record<string, SymbolMetrics>
  loaded: typeof EVERYTHING
}

// The hook with the sort kept above it, as the settings keep it.
const mount = (start: Partial<Given> & { items: ListItem[] }, sort: WatchlistSort | null = DESC) => {
  const onSort = vi.fn()
  let given: Given = { listId: 'one', view: 'list', visible: start.items, quotes: {}, metrics: {}, loaded: EVERYTHING, ...start }
  const view = renderHook(
    ({ metrics, ...props }: Given) => {
      const [chosen, setChosen] = useState(sort)
      const wanted = useWatchlistSort({
        ...props,
        sort: chosen,
        extras: { metrics, earnings: {} },
        onSort: (next) => {
          onSort(next)
          setChosen(next)
        },
      })
      return { ...wanted, setChosen }
    },
    { initialProps: given },
  )
  return {
    onSort,
    shown: () => view.result.current.shown.map((entry) => ('kind' in entry ? `[${entry.title}]` : entry.symbol)).join(' '),
    given: (next: Partial<Given>) => {
      given = { ...given, ...next }
      view.rerender(given)
    },
    click: (column: SortColumn = 'change') => act(() => view.result.current.sortBy(column)),
    changedElsewhere: (next: WatchlistSort | null) => act(() => view.result.current.setChosen(next)),
  }
}

const abc = ['A', 'B', 'C'].map(item)

afterEach(() => {
  vi.useRealTimers()
})

test('Should compare a repeated click with the rendered sequence', () => {
  const list = mount({ items: abc, quotes: quotesOf({ A: 3, B: 1, C: 2 }) })
  expect(list.shown()).toBe('A C B')
  list.given({ quotes: quotesOf({ A: 1, B: 2, C: 3 }) })
  expect(list.shown()).toBe('A C B')
  list.click()
  expect(list.onSort).toHaveBeenLastCalledWith(DESC)
  expect(list.shown()).toBe('C B A')
  list.click()
  expect(list.onSort).toHaveBeenLastCalledWith(ASC)
  expect(list.shown()).toBe('A B C')
  list.click()
  expect(list.onSort).toHaveBeenLastCalledWith(null)
  expect(list.shown()).toBe('A B C')
})

test('Should reverse on a click when the rows shown are already in order', () => {
  const list = mount({ items: abc, visible: ['A', 'C', 'B'].map(item), quotes: quotesOf({ A: 1, B: 2, C: 3 }) })
  expect(list.shown()).toBe('C B A')
  list.click()
  expect(list.onSort).toHaveBeenLastCalledWith(ASC)
  expect(list.shown()).toBe('A B C')
})

test('Should keep the order through a filter that hides a whole section, and once it is gone', () => {
  const items = [item('A'), item('B'), section('One'), item('C'), item('D'), section('Two'), item('E'), item('F')]
  const list = mount({ items, quotes: quotesOf({ A: 1, B: 2, C: 3, D: 4, E: 5, F: 6 }) })
  expect(list.shown()).toBe('B A [One] D C [Two] F E')
  list.given({ quotes: quotesOf({ A: 6, B: 5, C: 4, D: 3, E: 2, F: 1 }) })
  list.given({ visible: [item('A'), item('B'), section('Two'), item('E'), item('F')] })
  expect(list.shown()).toBe('B A [Two] F E')
  list.given({ visible: items })
  expect(list.shown()).toBe('B A [One] D C [Two] F E')
})

test('Should not move the rows when a section is removed', () => {
  const items = [item('A'), item('B'), section('One'), item('C'), item('D')]
  const list = mount({ items, quotes: quotesOf({ A: 1, B: 2, C: 3, D: 4 }) })
  expect(list.shown()).toBe('B A [One] D C')
  const without = ['A', 'B', 'C', 'D'].map(item)
  list.given({ items: without, visible: without })
  expect(list.shown()).toBe('B A D C')
})

test('Should forget a removed symbol so adding it later appends it to the frozen order', () => {
  const list = mount({ items: abc, quotes: quotesOf({ A: 1, B: 3, C: 2 }) })
  expect(list.shown()).toBe('B C A')
  const without = ['A', 'C'].map(item)
  list.given({ items: without, visible: without })
  expect(list.shown()).toBe('C A')
  list.given({ items: abc, visible: abc })
  expect(list.shown()).toBe('C A B')
})

test('Should sort a list once each time it is opened, when its prices arrive', () => {
  const nothing = { quotes: false, metrics: false, earnings: false }
  const first = ['A', 'B'].map(item)
  const second = ['C', 'D'].map(item)
  const list = mount({ items: first, loaded: nothing })
  expect(list.shown()).toBe('A B')
  list.given({ quotes: quotesOf({ A: 1, B: 2 }), loaded: EVERYTHING })
  expect(list.shown()).toBe('B A')
  list.given({ quotes: quotesOf({ A: 3, B: 2 }) })
  expect(list.shown()).toBe('B A')

  list.given({ listId: 'two', items: second, visible: second, loaded: nothing })
  expect(list.shown()).toBe('C D')
  list.given({ quotes: quotesOf({ A: 3, B: 2, C: 1, D: 2 }), loaded: EVERYTHING })
  expect(list.shown()).toBe('D C')
  list.given({ quotes: quotesOf({ A: 3, B: 2, C: 3, D: 2 }) })
  expect(list.shown()).toBe('D C')

  list.given({ listId: 'one', items: first, visible: first, loaded: nothing })
  expect(list.shown()).toBe('A B')
  list.given({ loaded: EVERYTHING })
  list.given({ quotes: quotesOf({ A: 1, B: 2 }) })
  expect(list.shown()).toBe('A B')
})

test('Should keep the order of the list while a filter shows every watchlist', () => {
  const own = ['A', 'B'].map(item)
  const every = ['A', 'B', 'C'].map(item)
  const list = mount({ items: own, quotes: quotesOf({ A: 1, B: 2, C: 3 }) })
  expect(list.shown()).toBe('B A')
  list.given({ quotes: quotesOf({ A: 3, B: 2, C: 1 }) })
  list.given({ view: 'all:filter', items: every, visible: every })
  expect(list.shown()).toBe('A B C')
  list.given({ quotes: quotesOf({ A: 1, B: 2, C: 3 }) })
  expect(list.shown()).toBe('A B C')
  list.click()
  expect(list.shown()).toBe('C B A')
  list.given({ quotes: quotesOf({ A: 3, B: 2, C: 1 }) })
  list.given({ view: 'list', items: own, visible: own })
  expect(list.shown()).toBe('B A')
})

test('Should sort once the data arrives after a click made before it', () => {
  const loading = { quotes: true, metrics: false, earnings: false }
  const list = mount({ items: abc, quotes: quotesOf({ A: 1, B: 2, C: 3 }), loaded: loading })
  expect(list.shown()).toBe('C B A')
  list.click('rsi')
  expect(list.onSort).toHaveBeenLastCalledWith({ column: 'rsi', direction: 'desc' })
  expect(list.shown()).toBe('A B C')
  list.given({ metrics: metricsOf({ B: 40 }) })
  expect(list.shown()).toBe('B A C')
  list.given({ metrics: metricsOf({ A: 30, B: 40, C: 50 }), loaded: EVERYTHING })
  expect(list.shown()).toBe('C B A')
  list.given({ metrics: metricsOf({ A: 90, B: 40, C: 50 }) })
  expect(list.shown()).toBe('C B A')
})

test('Should sort again when another tab or Google Drive changes the sort', () => {
  const list = mount({ items: abc, quotes: quotesOf({ A: 1, B: 2, C: 3 }) })
  expect(list.shown()).toBe('C B A')
  list.given({ quotes: quotesOf({ A: 2, B: 1, C: 3 }) })
  list.changedElsewhere(ASC)
  expect(list.shown()).toBe('B A C')
  list.given({ quotes: quotesOf({ A: 1, B: 2, C: 3 }) })
  expect(list.shown()).toBe('B A C')
  list.given({ quotes: quotesOf({ A: 3, B: 2, C: 1 }) })
  list.changedElsewhere(DESC)
  expect(list.shown()).toBe('A B C')
  expect(list.onSort).not.toHaveBeenCalled()
})

test('Should drop the order of a list once another is shown, even before its prices arrive', () => {
  const nothing = { quotes: false, metrics: false, earnings: false }
  const first = ['A', 'B'].map(item)
  const second = ['C', 'D'].map(item)
  const list = mount({ items: first, quotes: quotesOf({ A: 1, B: 2 }) })
  expect(list.shown()).toBe('B A')
  list.given({ listId: 'two', items: second, visible: second, loaded: nothing })
  list.given({ listId: 'one', items: first, visible: first, quotes: quotesOf({ A: 3, B: 2 }) })
  expect(list.shown()).toBe('A B')
})

test('Should sort a filter over every watchlist again each time it is put back', () => {
  const list = mount({ items: abc, quotes: quotesOf({ A: 1, B: 2, C: 3 }) })
  const without = ['A', 'C'].map(item)
  list.given({ view: 'all:filter' })
  expect(list.shown()).toBe('C B A')
  list.given({ view: 'list' })
  list.given({ items: without, visible: without })
  list.given({ items: abc, visible: abc })
  list.given({ quotes: quotesOf({ A: 3, B: 1, C: 2 }) })
  expect(list.shown()).toBe('C A B')
  list.given({ view: 'all:filter' })
  expect(list.shown()).toBe('A C B')
})

test('Should sort once every price is in, not with the first answer that brings only some', async () => {
  vi.useFakeTimers()
  const items = ['A', 'B', 'C', 'D'].map(item)
  const symbols = ['A', 'B', 'C', 'D']
  const prices = quotesOf({ A: 1, B: 2, C: 3, D: 4 })
  let asked = 0
  const fetcher = async () => (asked++ === 0 ? [prices.A, prices.B] : Object.values(prices))
  const { result } = renderHook(() => {
    const { quotes, loaded } = useQuotes(symbols, fetcher)
    const extras = { metrics: {}, earnings: {} }
    return useWatchlistSort({ listId: 'one', view: 'list', items, visible: items, sort: DESC, quotes, extras, loaded: { ...EVERYTHING, quotes: loaded }, onSort: () => undefined })
  })
  const shown = () => result.current.shown.map((entry) => ('kind' in entry ? entry.title : entry.symbol)).join(' ')
  await act(async () => vi.advanceTimersByTimeAsync(0))
  expect(shown()).toBe('B A C D')
  await act(async () => vi.advanceTimersByTimeAsync(15_000))
  expect(shown()).toBe('D C B A')
})
