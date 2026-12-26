import { type CreatePriceLineOptions, type IPriceLine, type ISeriesPrimitive, LineStyle, type Time } from 'lightweight-charts'
import { useEffect, useRef } from 'react'
import type { ExtendedQuote, ExtendedSession, ScaleMode } from '../../shared/types'
import { readableTextOn } from '../theme/alpha'
import { formatPercent, formatPrice } from './format'
import type { ChartHandles } from './useChart'

type Colors = Record<ExtendedSession, string>

type UseExtendedLineArgs = {
  handles: ChartHandles | null
  extended: ExtendedQuote | null
  symbol: string
  scale: ScaleMode
  lastIndex: number
  colors: Colors
}

type FitSource = { price: () => number | null; lastIndex: () => number }

// The percent and the indexed axis say no prices, so the label says it beside the percent.
const labelOf = ({ price, changePercent }: ExtendedQuote, symbol: string, scale: ScaleMode): string =>
  scale === 'percent' || scale === 'indexed' ? `${formatPrice(price, symbol)} ${formatPercent(changePercent)}` : formatPercent(changePercent)

export const extendedLineOptions = (extended: ExtendedQuote, colors: Colors, symbol: string, scale: ScaleMode): CreatePriceLineOptions => ({
  price: extended.price,
  color: colors[extended.session],
  lineWidth: 1,
  lineStyle: LineStyle.LargeDashed,
  axisLabelVisible: true,
  axisLabelTextColor: readableTextOn(colors[extended.session]),
  title: labelOf(extended, symbol, scale),
})

// A price line does not count for the automatic scale. It does here, but only with the last bar in sight:
// over an old stretch, today's price would flatten its candles.
export const createExtendedFit = ({ price, lastIndex }: FitSource): ISeriesPrimitive<Time> => ({
  autoscaleInfo: (start, end) => {
    const value = price()
    const last = lastIndex()
    if (value === null || end < last || start > last) return null
    return { priceRange: { minValue: value, maxValue: value } }
  },
})

export const useExtendedLine = ({ handles, extended, symbol, scale, lastIndex, colors }: UseExtendedLineArgs): void => {
  const lineRef = useRef<IPriceLine | null>(null)
  const latest = useRef({ extended, symbol, scale, lastIndex, colors })
  const main = handles?.main ?? null
  const visible = extended !== null

  // Before the effect that adds the line, which reads what this one keeps.
  useEffect(() => {
    latest.current = { extended, symbol, scale, lastIndex, colors }
    if (lineRef.current && extended) lineRef.current.applyOptions(extendedLineOptions(extended, colors, symbol, scale))
  }, [extended?.session, extended?.price, extended?.changePercent, symbol, scale, colors.pre, colors.post, lastIndex])

  useEffect(() => {
    const { extended: shown, colors: tones, symbol: of, scale: axis } = latest.current
    if (!main || !visible || !shown) return undefined
    const line = main.createPriceLine(extendedLineOptions(shown, tones, of, axis))
    const fit = createExtendedFit({ price: () => latest.current.extended?.price ?? null, lastIndex: () => latest.current.lastIndex })
    main.attachPrimitive(fit)
    lineRef.current = line
    return () => {
      lineRef.current = null
      if (!handles?.isAlive()) return
      try {
        main.removePriceLine(line)
        main.detachPrimitive(fit)
      } catch {
        return
      }
    }
  }, [main, visible])
}
