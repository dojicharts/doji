import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Dividend, Earnings } from '../../shared/types'
import { dividendLabel, dividendOfBar } from '../domain/dividends'
import { reportLabel, reportOfBar } from '../domain/earningsReport'
import { useT } from '../i18n/LanguageContext'
import { Legend, type LegendProps } from './Legend'
import type { HoverStore } from './hoverStore'
import { type SeriesData, hoverAt } from './seriesData'

type LiveLegendProps = Omit<LegendProps, 'values' | 'dividend' | 'report'> & {
  hover: HoverStore
  data: SeriesData
  dividends?: Dividend[]
  reports?: Earnings | null
}

const NO_DIVIDENDS: Dividend[] = []

const inRow = (element: EventTarget | null): boolean => element instanceof Element && element.closest('[data-legend-row]') !== null

export const LiveLegend = ({ hover, data, dividends = NO_DIVIDENDS, reports = null, ...legend }: LiveLegendProps) => {
  const t = useT()
  const hovered = useSyncExternalStore(hover.subscribe, hover.get)
  // The chart sees the pointer leave when it goes onto a row of the legend. While it is on one, the legend keeps the bar it
  // showed, so that its rows do not move from under the pointer, which would take it off them and back on the chart.
  const lastHovered = useRef<number | null>(null)
  const [held, setHeld] = useState<number | null>(null)
  if (hovered !== null) lastHovered.current = hovered
  useEffect(() => {
    if (hovered !== null) setHeld(null)
  }, [hovered])
  const last = data.bars.length - 1
  const wanted = held ?? hovered
  const shown = wanted !== null && wanted >= 0 && wanted <= last ? wanted : last
  const values = hoverAt(data, shown) ?? hoverAt(data, last)
  const paid = dividendOfBar(dividends, data.bars, shown, legend.timeframe)
  const reported = reportOfBar(reports, data.bars, shown, legend.timeframe)

  return (
    <div
      style={{ display: 'contents' }}
      onPointerOver={(event) => {
        if (inRow(event.target) && !inRow(event.relatedTarget)) setHeld(lastHovered.current)
      }}
      onPointerOut={(event) => {
        if (inRow(event.target) && !inRow(event.relatedTarget)) setHeld(null)
      }}
    >
      <Legend {...legend} values={values} dividend={paid ? dividendLabel(paid, t) : null} report={reported ? reportLabel(reported, t) : null} />
    </div>
  )
}
