import { type RefObject, useState } from 'react'
import { displaySymbol } from '../../../shared/symbols'
import type { ChartSettings, Drawing, DrawingKind, ExtendedQuote, History, Indicators, LineLook, ScaleMode, Timeframe, Holding } from '../../../shared/types'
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

const NO_LINES: Drawing[] = []

const ignore = (): void => undefined

const hasBars = (history: History | null): history is History => history !== null && history.bars.length > 0

export const ChartArea = ({
  symbol,
  status,
  history,
  errorCode,
  timeframe,
  indicators,
  settings,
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
  const [lastShown, setLastShown] = useState<History | null>(hasBars(history) ? history : null)
  const loading = status === 'loading'
  const shown = hasBars(history) ? history : loading ? lastShown : null

  if (hasBars(history) && history !== lastShown) setLastShown(history)

  if (loading && !shown) return <Styles.Message>{t('chart.loading')}</Styles.Message>

  if (errorCode === 'not_found' || (history && history.bars.length === 0)) {
    return <Styles.Message>{t('chart.noData', { symbol: displaySymbol(symbol) })}</Styles.Message>
  }

  if (!shown) {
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
    <>
      <ChartView
        history={shown}
        timeframe={timeframe}
        indicators={indicators}
        settings={settings}
        live={live}
        extended={loading ? null : extended}
        viewId={viewId}
        asOf={asOf}
        onPickBar={onPickBar}
        screenshotRef={screenshotRef}
        lines={loading ? NO_LINES : lines}
        tool={loading ? 'cursor' : tool}
        onLinesChange={loading ? ignore : onLinesChange}
        looks={looks}
        onLook={loading ? ignore : onLook}
        onToolDone={loading ? ignore : onToolDone}
        onScale={onScale}
        holding={loading ? undefined : holding}
        currency={currency}
        inEuros={inEuros}
        locked={locked}
        onIndicators={onIndicators}
      />
      {loading && <Styles.Veil role="status">{t('chart.loadingSymbol', { symbol: displaySymbol(symbol) })}</Styles.Veil>}
    </>
  )
}
