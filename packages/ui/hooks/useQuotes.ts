import { useEffect, useRef, useState } from 'react'
import type { ExtendedQuote, LiveTick, Quote } from '../../shared/types'
import type { OpenTicks } from '../api/client'
import { useDoji } from '../api/DojiContext'
import { EMPTY_BOOK, LIVE_WINDOW_MS, type QuoteBook, applyPolled, applyTicks, isLive, quietSymbols } from '../domain/liveQuotes'

// `loaded` says that the prices of the symbols asked for now are in: each one has had a price, or an answer
// brought none that was missing, as happens with a symbol nobody has a price for.
type Quotes = Pick<QuoteBook, 'quotes' | 'receivedAt' | 'extendedAt'> & { live: boolean; loaded: boolean }

const REFRESH_MS = 15_000
const FULL_REFRESH_EVERY = 4

export const useQuotes = (
  symbols: string[],
  fetchQuotes?: (symbols: string[]) => Promise<Quote[]>,
  background = false,
  openStream?: OpenTicks,
): Quotes => {
  const doji = useDoji()
  const ask = fetchQuotes ?? doji.getQuotes
  const listen = openStream ?? doji.openTicks
  const [book, setBook] = useState(EMPTY_BOOK)
  const [live, setLive] = useState(false)
  const [loadedKey, setLoadedKey] = useState('')
  const bookRef = useRef<QuoteBook>(EMPTY_BOOK)
  const fetchRef = useRef(ask)
  const openRef = useRef(listen)
  const key = [...symbols].sort().join(',')

  useEffect(() => {
    fetchRef.current = ask
    openRef.current = listen
  }, [ask, listen])

  useEffect(() => {
    if (!key) return undefined
    let active = true
    let issued = 0
    const appliedFor = new Map<string, number>()
    let cycle = 0
    setLoadedKey('')
    let closeStream: (() => void) | null = null
    const list = key.split(',')
    const priced = new Set<string>()
    let pricedAtLastAnswer: number | null = null
    const isWanted = (): boolean => background || document.visibilityState === 'visible'

    const keep = (book: QuoteBook): void => {
      bookRef.current = book
      setBook(book)
      setLive(isLive(book, list, Date.now()))
    }

    // A backup brings a long list in rounds and a request can fail, so one answer is not always all of them.
    const answered = (): void => {
      const count = list.filter((symbol) => priced.has(symbol)).length
      if (count === list.length || (count > 0 && count === pricedAtLastAnswer)) setLoadedKey(key)
      pricedAtLastAnswer = count
    }

    // Live prices count too, once a first request has ended: they may be all there is while the requests fail.
    const ticked = (ticks: LiveTick[]): void => {
      ticks.forEach(({ symbol }) => {
        if (bookRef.current.quotes[symbol]) priced.add(symbol)
      })
      if (pricedAtLastAnswer !== null && list.every((symbol) => priced.has(symbol))) setLoadedKey(key)
    }

    const load = (wanted: string[]): void => {
      if (wanted.length === 0) return
      issued += 1
      const order = issued
      const sentAt = Date.now()
      fetchRef
        .current(wanted)
        .then((received) => {
          if (!active) return
          received.forEach((quote) => priced.add(quote.symbol))
          answered()
          const newest = received.filter((quote) => (appliedFor.get(quote.symbol) ?? 0) < order)
          if (newest.length === 0) return
          newest.forEach((quote) => appliedFor.set(quote.symbol, order))
          keep(applyPolled(bookRef.current, newest, sentAt, Date.now()))
        })
        .catch(() => {
          if (active) answered()
        })
    }

    const syncStream = (): void => {
      if (isWanted() && !closeStream) {
        closeStream = openRef.current(list, (ticks) => {
          if (!active) return
          keep(applyTicks(bookRef.current, ticks, Date.now()))
          ticked(ticks)
        })
        return
      }
      if (isWanted() || !closeStream) return
      closeStream()
      closeStream = null
    }

    load(list)
    syncStream()
    document.addEventListener('visibilitychange', syncStream)
    const timer = setInterval(() => {
      const now = Date.now()
      setLive(isLive(bookRef.current, list, now))
      if (!isWanted()) return
      cycle += 1
      load(cycle % FULL_REFRESH_EVERY === 0 ? list : quietSymbols(bookRef.current, list, now))
    }, REFRESH_MS)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', syncStream)
      closeStream?.()
    }
  }, [key, background])

  return { quotes: book.quotes, receivedAt: book.receivedAt, extendedAt: book.extendedAt, live, loaded: key !== '' && loadedKey === key }
}

// Check age on entry. If the connection drops, expiring a trade already on screen
// would roll its candle back to the saved close that it just replaced.
const useCurrentPrice = (symbol: string, received: number | undefined): boolean => {
  const [accepted, setAccepted] = useState<string | null>(null)
  const current = accepted === symbol || (received !== undefined && Date.now() - received < LIVE_WINDOW_MS)
  const next = current ? symbol : null
  if (accepted !== next) setAccepted(next)
  return current
}

export const useChartQuote = (symbol: string, prices: Quotes): Quote | undefined => {
  const current = useCurrentPrice(symbol, prices.receivedAt[symbol])
  return current ? prices.quotes[symbol] : undefined
}

// The stream can keep the extended session alive while the regular close waits for the next poll.
export const useChartExtended = (symbol: string, prices: Quotes): ExtendedQuote | null => {
  const since = Math.max(prices.extendedAt[symbol] ?? -Infinity, prices.receivedAt[symbol] ?? -Infinity)
  const current = useCurrentPrice(symbol, since)
  return current ? prices.quotes[symbol]?.extended ?? null : null
}
