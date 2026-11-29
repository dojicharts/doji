import { useEffect, useRef, useState } from 'react'
import type { NewsItem } from '../../shared/types'
import { useDoji } from '../api/DojiContext'

type Loaded = { symbol: string; news: NewsItem[] | null }

export const useNews = (
  symbol: string,
  open: boolean,
  fetchNews?: (symbol: string) => Promise<NewsItem[]>,
): NewsItem[] | null | undefined => {
  const doji = useDoji()
  const ask = fetchNews ?? doji.getNews
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const fetchRef = useRef(ask)

  useEffect(() => {
    fetchRef.current = ask
  }, [ask])

  useEffect(() => {
    if (!open) return undefined
    let active = true
    fetchRef
      .current(symbol)
      .then((news) => {
        if (active) setLoaded({ symbol, news })
      })
      .catch(() => {
        if (active) setLoaded({ symbol, news: null })
      })
    return () => {
      active = false
    }
  }, [symbol, open])

  return loaded?.symbol === symbol ? loaded.news : undefined
}
