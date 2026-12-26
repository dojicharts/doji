import { useEffect, useRef, useState } from 'react'
import type { SymbolMetrics } from '../../shared/symbolMetrics'
import type { WatchMetricsAnswer } from '../api/client'
import { useDoji } from '../api/DojiContext'

type Delays = { soon: number; later: number }

type MetricsWanted = { enabled: boolean; withLevel: boolean; everyList?: boolean }

const DELAYS: Delays = { soon: 3000, later: 5 * 60_000 }
const NO_METRICS: Record<string, SymbolMetrics> = {}

export const useWatchMetrics = (
  symbols: string[],
  { enabled, withLevel, everyList = false }: MetricsWanted,
  fetchMetrics?: (symbols: string[], withLevel: boolean, everyList?: boolean) => Promise<WatchMetricsAnswer>,
  delays: Delays = DELAYS,
): { metrics: Record<string, SymbolMetrics>; loaded: boolean } => {
  const doji = useDoji()
  const askMetrics = fetchMetrics ?? doji.getWatchMetrics
  // `loaded` once the server had every history asked for. It stays so while the server refreshes them.
  const [answer, setAnswer] = useState<{ key: string; metrics: Record<string, SymbolMetrics>; loaded: boolean } | null>(null)
  const fetchRef = useRef(askMetrics)
  const key = [...new Set(symbols)].sort().join(',')
  const asked = `${key}|${withLevel}|${everyList}`

  useEffect(() => {
    fetchRef.current = askMetrics
  }, [askMetrics])

  useEffect(() => {
    if (!enabled || !key) return undefined
    let active = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const ask = () => {
      fetchRef
        .current(key.split(','), withLevel, everyList)
        .then((next) => {
          if (!active) return
          setAnswer((last) => ({ key: asked, metrics: next.metrics, loaded: next.pending === 0 || (last?.key === asked && last.loaded) }))
          timer = setTimeout(ask, next.pending > 0 ? delays.soon : delays.later)
        })
        .catch(() => {
          if (active) timer = setTimeout(ask, delays.soon)
        })
    }
    ask()
    return () => {
      active = false
      if (timer !== null) clearTimeout(timer)
    }
  }, [enabled, key, withLevel, everyList, asked, delays.soon, delays.later])

  const current = enabled && answer?.key === asked ? answer : null
  return { metrics: current?.metrics ?? NO_METRICS, loaded: current?.loaded ?? false }
}
