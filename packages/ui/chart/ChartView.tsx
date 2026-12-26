import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from 'styled-components'
import type { ChartSettings, Dividend, Drawing, DrawingKind, ExtendedQuote, History, Holding, Indicators, LineLook, ScaleMode, Timeframe } from '../../shared/types'
import { changedLook, kindOf } from '../domain/lineLooks'
import type { LivePrice } from '../domain/liveBar'
import { dividendsAsOf, earningsAsOf } from '../domain/replay'
import { splitBasis } from '../domain/splits'
import { useAskToNotify } from '../hooks/useAlerts'
import { useEarnings } from '../hooks/useEarnings'
import { useSaveFile } from '../hooks/useSaveFile'
import { dateFormat } from '../i18n/formats'
import { useLanguage, useT } from '../i18n/LanguageContext'
import type { Tool } from '../state/appReducer'
import { LineToolbar } from './LineToolbar'
import { type Spot, toolbarSpot } from './toolbarSpot'
import { RangeBar } from './RangeBar'
import { type RangeKey, centerOn, rangeOf } from './rangeButtons'
import { todayIso } from '../../shared/dates'
import { LiveLegend } from './LiveLegend'
import { nextEarningsLabel } from './earningsMarks'
import { imageName, saveChartImage } from './screenshot'
import * as Styles from './styles'
import { RANGE_BAR_HEIGHT } from './styles'
import { type ViewStore, sharedViewStore } from './savedViews'
import { useAutoFit } from './useAutoFit'
import { useBackToPresent } from './useBackToPresent'
import { useDivergences } from './useDivergences'
import { useOpenGaps } from './useOpenGaps'
import { usePatternMarkers } from './usePatternMarkers'
import { usePositionLine } from './usePositionLine'
import { usePickBar } from './usePickBar'
import { useChart } from './useChart'
import { useDrawing } from './useDrawing'
import { useEarningsMarks } from './useEarningsMarks'
import { useExtendedLine } from './useExtendedLine'
import { LEVEL_LOOK } from './levelsPrimitive'
import { useLevels } from './useLevels'
import { useVolumeProfile } from './useVolumeProfile'

type ChartViewProps = {
  history: History
  timeframe: Timeframe
  indicators: Indicators
  settings: ChartSettings
  live?: LivePrice | null
  extended?: ExtendedQuote | null
  viewId?: string
  asOf?: string | null
  onPickBar?: (time: string, timeframe: Timeframe) => void
  screenshotRef?: RefObject<(() => void) | null>
  lines: Drawing[]
  tool: Tool
  onLinesChange: (lines: Drawing[]) => void
  looks?: Partial<Record<DrawingKind, LineLook>>
  onLook?: (kind: DrawingKind, look: LineLook) => void
  onToolDone: () => void
  onScale?: (scale: ScaleMode) => void
  holding?: Holding
  currency?: string
  inEuros?: boolean
  locked?: boolean
  onIndicators?: (indicators: Indicators) => void
}

const NO_LOOKS: Partial<Record<DrawingKind, LineLook>> = {}

const NO_DIVIDENDS: Dividend[] = []

const DEFAULT_SPAN = 150

const READ_ONLY_VIEWS: ViewStore = { get: (key) => sharedViewStore.get(key), set: () => undefined }

const FETCHED_AT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }

export const ChartView = ({
  history,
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
  looks = NO_LOOKS,
  onLook,
  onToolDone,
  onScale,
  holding,
  currency,
  inEuros = false,
  locked = false,
  onIndicators,
}: ChartViewProps) => {
  const theme = useTheme()
  const t = useT()
  const language = useLanguage()
  const askToNotify = useAskToNotify()
  const { containerRef, handles, data, rsiPaneTop, macdPaneTop, hover } = useChart({
    history,
    timeframe,
    theme,
    indicators,
    settings,
    live,
    viewId,
    views: asOf ? READ_ONLY_VIEWS : sharedViewStore,
    inEuros,
  })
  const { manual, release, fit } = useAutoFit(handles, history.info.symbol)
  const levels = useLevels({ handles, history, settings: indicators.levels, lines, color: theme.chart.levels })
  const { selectedLine, selectedBox, updateLine, deleteSelected } = useDrawing({
    handles,
    symbol: history.info.symbol,
    lines,
    timeframe,
    rsiVisible: indicators.rsi.visible,
    tool,
    onToolDone,
    onLinesChange,
    onVerticalDrag: release,
    defaultColor: theme.chart.line,
    looks,
    measureColors: { up: theme.chart.up, down: theme.chart.down },
    tones: { profit: theme.chart.up, loss: theme.chart.down },
    levels,
    levelLook: { ...LEVEL_LOOK, color: theme.chart.levels },
    handleFill: theme.chart.bg,
    priceBasis: splitBasis(history),
    t,
    locked,
  })
  useVolumeProfile({
    handles,
    bars: data.bars,
    settings: indicators.volumeProfile,
    colors: { up: theme.chart.up, down: theme.chart.down, poc: theme.ui.accent },
  })
  const loadedEarnings = useEarnings(history.info.symbol)
  const earnings = useMemo(
    () => (loadedEarnings && indicators.marks.earnings ? earningsAsOf(loadedEarnings, asOf) : null),
    [loadedEarnings, asOf, indicators.marks.earnings],
  )
  const dividends = useMemo(
    () => (indicators.marks.dividends ? dividendsAsOf(history.dividends ?? NO_DIVIDENDS, asOf) : NO_DIVIDENDS),
    [history.dividends, asOf, indicators.marks.dividends],
  )
  usePickBar(handles, data.bars, onPickBar ? (time) => onPickBar(time, timeframe) : undefined)
  useBackToPresent(handles, asOf)
  useDivergences({
    handles,
    bars: data.bars,
    visible: indicators.divergences.visible,
    rsiLength: indicators.rsi.length,
    colors: { up: theme.chart.up, down: theme.chart.down },
  })
  useOpenGaps({ handles, bars: data.bars, settings: indicators.gaps, colors: { up: theme.chart.up, down: theme.chart.down } })
  usePatternMarkers({
    handles,
    bars: data.bars,
    settings: indicators.patterns,
    colors: { up: theme.chart.up, down: theme.chart.down, neutral: theme.ui.textMuted },
  })
  usePositionLine({
    handles,
    holding: asOf ? undefined : holding,
    price: live?.price ?? data.bars.at(-1)?.close ?? null,
    currency,
    colors: { up: theme.chart.up, down: theme.chart.down },
  })
  useExtendedLine({
    handles,
    extended: asOf ? null : extended,
    symbol: history.info.symbol,
    scale: settings.scale,
    lastIndex: data.bars.length - 1,
    colors: { pre: theme.ui.preMarket, post: theme.ui.postMarket },
  })
  useEarningsMarks({
    handles,
    earnings,
    dividends,
    colors: {
      past: theme.ui.textMuted,
      next: theme.ui.textMuted,
      background: theme.chart.bg,
      text: theme.chart.bg,
      beat: theme.chart.up,
      miss: theme.chart.down,
    },
  })
  const symbol = history.info.symbol

  const showRange = (key: RangeKey) => {
    if (!handles) return
    fit()
    handles.chart.timeScale().setVisibleLogicalRange(rangeOf(key, data.bars.map((bar) => bar.time), todayIso()))
  }

  const goTo = (date: string) => {
    if (!handles) return
    const shown = handles.chart.timeScale().getVisibleLogicalRange()
    const target = centerOn(
      date,
      data.bars.map((bar) => bar.time),
      shown ? shown.to - shown.from : DEFAULT_SPAN,
    )
    if (target) handles.chart.timeScale().setVisibleLogicalRange(target)
  }

  const changeLine = (line: Drawing) => {
    const look = selectedLine ? changedLook(selectedLine, line) : null
    updateLine(line)
    if (look) onLook?.(kindOf(line), look)
  }

  const { saveBlob } = useSaveFile()

  // The bar of the selected line goes by the drawing, out of the way of the legend: measured once it is on the page.
  const wrapperRef = useRef<HTMLDivElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const [spot, setSpot] = useState<Spot | null>(null)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const placed = selectedLine !== null

  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!wrapper || typeof ResizeObserver === 'undefined') return undefined
    const watch = new ResizeObserver(() => setRoom({ width: wrapper.clientWidth, height: wrapper.clientHeight }))
    watch.observe(wrapper)
    return () => watch.disconnect()
  }, [])

  // The rows of the legend change size with the values under the pointer, and the bar goes by where they are.
  const [legendTick, setLegendTick] = useState(0)

  useEffect(() => {
    const wrapper = wrapperRef.current
    if (!placed || !wrapper || typeof ResizeObserver === 'undefined') return undefined
    const resized = new ResizeObserver(() => setLegendTick((tick) => tick + 1))
    const watchRows = () => {
      resized.disconnect()
      wrapper.querySelectorAll('[data-legend-row]').forEach((row) => resized.observe(row))
    }
    watchRows()
    const changed = new MutationObserver(() => {
      watchRows()
      setLegendTick((tick) => tick + 1)
    })
    changed.observe(wrapper, { childList: true, subtree: true })
    return () => {
      resized.disconnect()
      changed.disconnect()
    }
  }, [placed])

  useLayoutEffect(() => {
    const wrapper = wrapperRef.current
    const toolbar = toolbarRef.current
    if (!placed || !wrapper || !toolbar) {
      setSpot(null)
      return
    }
    const origin = wrapper.getBoundingClientRect()
    // Each row counts with its buttons, which stand out of it, to the right.
    const avoid = [...wrapper.querySelectorAll<HTMLElement>('[data-legend-row]')].map((row) => {
      const rect = row.getBoundingClientRect()
      const actions = row.querySelector('[data-legend-actions]')?.getBoundingClientRect()
      return { left: rect.left - origin.left, top: rect.top - origin.top, right: Math.max(rect.right, actions?.right ?? 0) - origin.left, bottom: rect.bottom - origin.top }
    })
    const priceAxis = handles?.chart.priceScale('right').width() ?? 0
    const timeAxis = handles?.chart.timeScale().height() ?? 0
    const next = toolbarSpot({
      shape: selectedBox,
      area: { width: origin.width - priceAxis, height: origin.height - RANGE_BAR_HEIGHT - timeAxis },
      toolbar: { width: toolbar.offsetWidth, height: toolbar.offsetHeight },
      avoid,
    })
    setSpot((current) => (current && current.left === next.left && current.top === next.top && current.up === next.up ? current : next))
  }, [placed, handles, selectedBox, selectedLine, room, legendTick, indicators, rsiPaneTop, macdPaneTop])

  useEffect(() => {
    if (!screenshotRef) return undefined
    screenshotRef.current = handles ? () => saveChartImage(handles.chart, imageName(symbol, timeframe, new Date()), saveBlob) : null
    return () => {
      screenshotRef.current = null
    }
  }, [screenshotRef, handles, symbol, timeframe, saveBlob])

  return (
    <Styles.Wrapper ref={wrapperRef}>
      <Styles.Canvas ref={containerRef} />
      <LiveLegend
        hover={hover}
        data={data}
        info={history.info}
        timeframe={timeframe}
        indicators={indicators}
        rsiPaneTop={rsiPaneTop}
        macdPaneTop={macdPaneTop}
        earnings={earnings ? nextEarningsLabel(earnings, t) : null}
        dividends={dividends}
        reports={earnings}
        inEuros={inEuros}
        onIndicators={onIndicators}
      />
      <RangeBar onRange={showRange} onGoTo={goTo} scale={settings.scale} onScale={onScale} />
      {selectedLine && (
        <LineToolbar
          line={selectedLine}
          onChange={changeLine}
          onDelete={deleteSelected}
          onArm={askToNotify}
          spot={spot}
          up={spot?.up}
          toolbarRef={toolbarRef}
        />
      )}
      {manual && (
        <Styles.AutoFit type="button" title={t('chart.autoFit.title')} onClick={fit}>
          {t('chart.autoFit')}
        </Styles.AutoFit>
      )}
      {history.source && !history.stale && (
        <Styles.Notice role="status">{t('chart.dataFromBackup', { source: history.source })}</Styles.Notice>
      )}
      {history.stale && (
        <Styles.Notice role="status">
          {t('chart.dataStale', { date: dateFormat(language, FETCHED_AT).format(new Date(history.fetchedAt)) })}
        </Styles.Notice>
      )}
    </Styles.Wrapper>
  )
}
