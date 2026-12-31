import type { RefObject } from 'react'
import { displaySymbol } from '../../../shared/symbols'
import type { ChartSettings, Drawing, DrawingKind, ExtendedQuote, History, Indicators, LineLook, ScaleMode, Timeframe, Holding } from '../../../shared/types'
import { formatPrice } from '../../chart/format'
import { ChartView } from '../../chart/ChartView'
import type { LivePrice } from '../../domain/liveBar'
import { useT } from '../../i18n/LanguageContext'
import type { Tool } from '../../state/appReducer'
import * as Styles from '../../styles'

type ChartAreaProps = {
  symbol: string
  status: 'loading' | 'ready' | 'error'
  history: History | null
  errorCode: string | null
  timeframe: Timeframe
  indicators: Indicators
  settings: ChartSettings
  loadingPrice?: number
  live?: LivePrice | null
  extended?: ExtendedQuote | null
  viewId?: string
  asOf?: string | null
  onPickBar?: (time: string) => void
  screenshotRef?: RefObject<(() => void) | null>
  lines: Drawing[]
  tool: Tool
  onLinesChange: (lines: Drawing[]) => void
  looks: Partial<Record<DrawingKind, LineLook>>
  onLook: (kind: DrawingKind, look: LineLook) => void
  onToolDone: () => void
  onScale?: (scale: ScaleMode) => void
  onRetry: () => void
  holding?: Holding
  currency?: string
  inEuros?: boolean
  locked?: boolean
  onIndicators?: (indicators: Indicators) => void
}

export const ChartArea = ({
  symbol,
  status,
  history,
  errorCode,
  timeframe,
  indicators,
  settings,
  loadingPrice,
  live = null,
  extended = null,
  viewId = 'main',
  asOf = null,
  onPickBar,
  screenshotRef,
  lines,
  tool,
  onLinesChange,
  looks,
  onLook,
  onToolDone,
  onScale,
  onRetry,
  holding,
  currency,
  inEuros = false,
  locked = false,
  onIndicators,
}: ChartAreaProps) => {
  const t = useT()
  if (status === 'loading') {
    return (
      <Styles.Message role="status">
        {t('chart.loadingSymbol', { symbol: displaySymbol(symbol) })}
        {loadingPrice !== undefined && <span>{[formatPrice(loadingPrice, symbol), currency].filter(Boolean).join(' ')}</span>}
      </Styles.Message>
    )
  }

  if (errorCode === 'not_found' || (history && history.bars.length === 0)) {
    return <Styles.Message>{t('chart.noData', { symbol: displaySymbol(symbol) })}</Styles.Message>
  }

  if (!history) {
    return (
      <Styles.Message>
        {t('chart.loadFailed')}
        <Styles.ActionButton type="button" onClick={onRetry}>
          {t('chart.retry')}
        </Styles.ActionButton>
      </Styles.Message>
    )
  }

  return (
    <ChartView
      key={symbol}
      history={history}
      timeframe={timeframe}
      indicators={indicators}
      settings={settings}
      live={live}
      extended={extended}
      viewId={viewId}
      asOf={asOf}
      onPickBar={onPickBar}
      screenshotRef={screenshotRef}
      lines={lines}
      tool={tool}
      onLinesChange={onLinesChange}
      looks={looks}
      onLook={onLook}
      onToolDone={onToolDone}
      onScale={onScale}
      holding={holding}
      currency={currency}
      inEuros={inEuros}
      locked={locked}
      onIndicators={onIndicators}
    />
  )
}
