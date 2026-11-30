import { useEffect, useRef, useState } from 'react'
import type { Earnings } from '../../shared/types'
import { useDoji } from '../api/DojiContext'

type Loaded = { symbol: string; earnings: Earnings }

export const useEarnings = (symbol: string, fetchEarnings?: (symbol: string) => Promise<Earnings>): Earnings | null => {
  const doji = useDoji()
  const ask = fetchEarnings ?? doji.getEarnings
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const fetchRef = useRef(ask)

  useEffect(() => {
    fetchRef.current = ask
  }, [ask])

  useEffect(() => {
    let active = true
    fetchRef
      .current(symbol)
      .then((earnings) => {
        if (active) setLoaded({ symbol, earnings })
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [symbol])

  return loaded?.symbol === symbol ? loaded.earnings : null
}
