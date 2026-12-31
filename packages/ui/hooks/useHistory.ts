import { useCallback, useEffect, useRef, useState } from 'react'
import type { History, Quote } from '../../shared/types'
import { isApiError } from '../api/client'
import { useDoji } from '../api/DojiContext'
import { formatPrice } from '../chart/format'
import { confirmsClose, livePriceOf } from '../domain/liveBar'
import { keepHistory } from '../domain/keepHistory'
import { type HistoryStore, forSymbol, sharedHistoryStore } from './historyStore'

type HistoryState = {
  symbol: string
  status: 'loading' | 'ready' | 'error'
  history: History | null
  errorCode: string | null
}

const REFRESH_MS = 15_000

const loading = (symbol: string): HistoryState => ({ symbol, status: 'loading', history: null, errorCode: null })

const ready = (symbol: string, history: History): HistoryState => ({ symbol, status: 'ready', history, errorCode: null })

// A successful request can still return the server's kept bars. A newer session
// cannot be drawn on yesterday's candle, and a tied trade must agree on its price.
const compatible = (history: History, quote: Quote | undefined): boolean => {
  const last = history.bars.at(-1)
  if (!last || !quote || quote.time === undefined || history.stale) return true
  const live = livePriceOf(quote, history)
  if (!live) {
    if (history.tradedAt !== undefined && quote.time < history.tradedAt) return true
    return formatPrice(quote.price, quote.symbol) === formatPrice(last.close, quote.symbol)
  }
  return live.day <= last.time && (live.time !== history.tradedAt || confirmsClose(history, live))
}

const usable = (history: History, quote: Quote | undefined): boolean => {
  const age = Date.now() - Date.parse(history.fetchedAt)
  const recent = !history.stale && age >= 0 && age < REFRESH_MS
  const live = livePriceOf(quote, history)
  return recent || (live !== null && confirmsClose(history, live))
}

export const useHistory = (
  symbol: string,
  quote?: Quote,
  fetchHistory?: (symbol: string) => Promise<History>,
  store: HistoryStore = sharedHistoryStore,
) => {
  const doji = useDoji()
  const ask = fetchHistory ?? doji.getHistory
  const [state, setState] = useState<HistoryState>(() => loading(symbol))
  const [attempt, setAttempt] = useState(0)
  const fetchRef = useRef(ask)

  useEffect(() => {
    fetchRef.current = ask
  }, [ask])

  // Admit a kept history once, including when a quote arrives while the request is pending.
  // Its age must not take an open chart off the screen during a refresh.
  const current = state.symbol === symbol ? state : loading(symbol)
  const saved = current.status === 'loading' ? store.get(symbol) : null
  const kept = forSymbol(saved, symbol) ? saved : null
  if (kept && usable(kept, quote)) setState(ready(symbol, kept))
  else if (current !== state) setState(current)

  const candidate = current.history ?? kept
  const shown = current.history && !compatible(current.history, quote) ? loading(symbol) : current
  // A more recently received poll may still describe a trade older than the one on file.
  const older = candidate?.tradedAt !== undefined && quote?.time !== undefined && quote.time < candidate.tradedAt
  const loadingQuote = older ? undefined : quote

  useEffect(() => {
    let active = true
    let missing = false
    let issued = 0
    let applied = 0
    const load = async () => {
      const order = ++issued
      try {
        const fresh = await fetchRef.current(symbol)
        if (!active || order < applied) return
        applied = order
        if (!forSymbol(fresh, symbol)) throw new Error('Unexpected symbol in history')
        const previous = store.get(symbol)
        const history = keepHistory(forSymbol(previous, symbol) ? previous : null, fresh)
        store.keep(symbol, history)
        setState(ready(symbol, history))
      } catch (error) {
        if (!active || order < applied) return
        applied = order
        const errorCode = isApiError(error) ? error.code : 'unavailable'
        missing = errorCode === 'not_found'
        const saved = store.get(symbol)
        if (!missing && forSymbol(saved, symbol) && saved.bars.length) {
          setState(ready(symbol, { ...saved, stale: true }))
        } else {
          setState({ symbol, status: 'error', history: null, errorCode })
        }
      }
    }
    load()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && !missing) load()
    }, REFRESH_MS)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [symbol, attempt, store])

  const retry = useCallback(() => {
    setState(loading(symbol))
    setAttempt((count) => count + 1)
  }, [symbol])

  // Replay can still advance through this symbol's bars while the live chart waits for a new session.
  return { ...shown, replayHistory: current.history, loadingQuote, retry }
}
