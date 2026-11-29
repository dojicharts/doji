import { useEffect, useState } from 'react'
import { useDoji } from '../api/DojiContext'

type Loaded = { symbol: string; source: string | null }

// What an <img> shows as the logo of a symbol. Null while it is being loaded and when there is none.
export const useLogo = (symbol: string): string | null => {
  const { logo } = useDoji()
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    if (!('load' in logo)) return undefined
    let active = true
    logo
      .load(symbol)
      .then((source) => {
        if (active) setLoaded({ symbol, source })
      })
      .catch(() => {
        if (active) setLoaded({ symbol, source: null })
      })
    return () => {
      active = false
    }
  }, [logo, symbol])

  // An address is known at once, so that the image is there from the first render.
  if ('at' in logo) return logo.at(symbol)
  return loaded?.symbol === symbol ? loaded.source : null
}
