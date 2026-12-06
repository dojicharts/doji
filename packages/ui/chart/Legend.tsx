import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useTheme } from 'styled-components'
import { priceDigits } from '../../shared/symbols'
import type { Indicators, SymbolInfo, Timeframe } from '../../shared/types'
import { IndicatorSettings, settingsName } from '../components/IndicatorSettings'
import { CloseIcon, EyeIcon, EyeOffIcon, GearIcon } from '../components/IndicatorSettings/icons'
import { SymbolLogo } from '../components/SymbolLogo'
import { type LegendTarget, isHidden, withHidden, withoutIndicator } from '../domain/indicatorList'
import { useT } from '../i18n/LanguageContext'
import { formatPercent, formatPrice, formatSigned, formatVolume } from './format'
import type { HoverValues } from './seriesData'
import * as Styles from './styles'

export type LegendProps = {
  info: SymbolInfo
  timeframe: Timeframe
  values: HoverValues | null
  indicators: Indicators
  rsiPaneTop: number | null
  macdPaneTop: number | null
  earnings?: string | null
  dividend?: string | null
  report?: string | null
  inEuros?: boolean
  // Without it the rows only show values: there is no way to change the indicators from here.
  onIndicators?: (indicators: Indicators) => void
}

// How far under a row a window of settings reaches: when it would not fit below, it opens above.
const POPOVER_ROOM = 300
const LEGEND_PADDING = 8
const PRICE_FIELDS = [
  ['O', 'open'],
  ['H', 'high'],
  ['L', 'low'],
  ['C', 'close'],
] as const

const keyOf = (target: LegendTarget): string => (typeof target === 'string' ? target : `average:${target.average}`)

type RowProps = {
  target: LegendTarget
  label: string
  indicators: Indicators
  onIndicators?: (indicators: Indicators) => void
  settingsFor: LegendTarget | null
  onSettings: (target: LegendTarget | null, up?: boolean) => void
  up: boolean
  children: ReactNode
}

const IndicatorRow = ({ target, label, indicators, onIndicators, settingsFor, onSettings, up, children }: RowProps) => {
  const t = useT()
  const hidden = isHidden(indicators, target)
  const name = settingsName(target, indicators, t)
  const key = keyOf(target)
  const open = settingsFor !== null && keyOf(settingsFor) === key
  const rowRef = useRef<HTMLDivElement>(null)
  const gearRef = useRef<HTMLButtonElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) bodyRef.current?.querySelector<HTMLElement>('input:not([disabled]), button:not([disabled])')?.focus()
  }, [open])

  const closeAndReturn = () => {
    onSettings(null)
    gearRef.current?.focus()
  }

  return (
    <Styles.LegendItem
      ref={rowRef}
      data-legend-row=""
      $hidden={hidden}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        event.stopPropagation()
        closeAndReturn()
      }}
    >
      <Styles.LegendLabel>{label}</Styles.LegendLabel>
      {!hidden && <Styles.LegendValues>{children}</Styles.LegendValues>}
      {onIndicators && (
        <Styles.LegendActions $hidden={hidden} data-legend-actions="">
          <Styles.LegendAction
            type="button"
            title={t(hidden ? 'chart.legend.show' : 'chart.legend.hide', { name })}
            aria-label={t(hidden ? 'chart.legend.show' : 'chart.legend.hide', { name })}
            onClick={() => onIndicators(withHidden(indicators, target, !hidden))}
          >
            {hidden ? <EyeOffIcon /> : <EyeIcon />}
          </Styles.LegendAction>
          <Styles.LegendAction
            ref={gearRef}
            type="button"
            data-legend-gear=""
            title={t('indicators.settings')}
            aria-label={t('indicators.settingsOf', { name })}
            aria-expanded={open}
            onClick={() => {
              if (open) return onSettings(null)
              const rect = rowRef.current?.getBoundingClientRect()
              onSettings(target, rect !== undefined && rect.bottom + POPOVER_ROOM > window.innerHeight)
            }}
          >
            <GearIcon />
          </Styles.LegendAction>
          <Styles.LegendAction
            type="button"
            title={t('indicators.remove', { name })}
            aria-label={t('indicators.remove', { name })}
            onClick={() => onIndicators(withoutIndicator(indicators, target))}
          >
            <CloseIcon />
          </Styles.LegendAction>
        </Styles.LegendActions>
      )}
      {onIndicators && open && (
        <Styles.LegendPopover $up={up} role="group" aria-label={t('indicators.settingsOf', { name })} data-legend-popover="">
          <Styles.LegendPopoverHeader>
            {name}
            <Styles.LegendAction
              type="button"
              title={t('chart.legend.closeSettings')}
              aria-label={t('chart.legend.closeSettings')}
              onClick={closeAndReturn}
            >
              <CloseIcon />
            </Styles.LegendAction>
          </Styles.LegendPopoverHeader>
          <Styles.LegendPopoverBody ref={bodyRef}>
            <IndicatorSettings target={target} indicators={indicators} onIndicators={onIndicators} />
          </Styles.LegendPopoverBody>
        </Styles.LegendPopover>
      )}
    </Styles.LegendItem>
  )
}

const Pair = ({ label, color, children }: { label?: string; color: string; children: string }) => (
  <Styles.LegendPair>
    {label && <Styles.LegendLabel>{label}</Styles.LegendLabel>}
    <Styles.LegendValue $color={color}>{children}</Styles.LegendValue>
  </Styles.LegendPair>
)

export const Legend = ({
  info,
  timeframe,
  values,
  indicators,
  rsiPaneTop,
  macdPaneTop,
  earnings = null,
  dividend = null,
  report = null,
  inEuros = false,
  onIndicators,
}: LegendProps) => {
  const theme = useTheme()
  const t = useT()
  const [settingsFor, setSettingsFor] = useState<LegendTarget | null>(null)
  const [up, setUp] = useState(false)
  const bar = values?.bar ?? null
  const rsi = values?.rsi ?? null
  const rsiMa = values?.rsiMa ?? null
  const reference = values?.previousClose ?? bar?.open ?? 0
  const change = bar ? bar.close - reference : 0
  const changePercent = reference !== 0 ? (change / reference) * 100 : 0
  const barColor = change >= 0 ? theme.chart.up : theme.chart.down
  const digits = priceDigits(info.symbol, bar?.close ?? reference)
  const title = [info.name, `1${t(`timeframe.${timeframe}`)}`, info.exchange, inEuros ? t('chart.legend.inEur') : null].filter(Boolean).join(' · ')
  const showRsi = indicators.rsi.visible && rsiPaneTop !== null
  const volumeMa = indicators.volumeMa.visible ? (values?.volumeMa ?? null) : null
  const bands = indicators.bollinger.visible ? (values?.bands ?? null) : null
  const macd = values?.macd ?? null
  const showMacd = indicators.macd.visible && macdPaneTop !== null
  const histogramColor = (macd?.histogram ?? 0) < 0 ? theme.chart.down : theme.chart.up

  // The settings of an indicator that is gone, or of one whose pane is, have nothing to show.
  const target = settingsFor
  const gone =
    target === null
      ? false
      : target === 'rsi'
        ? !showRsi
        : target === 'macd'
          ? !showMacd
          : target === 'volume'
            ? !indicators.volume.visible
            : target === 'bollinger'
              ? !indicators.bollinger.visible
              : !indicators.sma.some((item) => item.id === target.average)
  useEffect(() => {
    if (gone) setSettingsFor(null)
  }, [gone])

  useEffect(() => {
    if (settingsFor === null) return undefined
    const closeOutside = (event: PointerEvent) => {
      if (!(event.target as Element).closest?.('[data-legend-popover], [data-legend-gear]')) setSettingsFor(null)
    }
    window.addEventListener('pointerdown', closeOutside)
    return () => window.removeEventListener('pointerdown', closeOutside)
  }, [settingsFor])

  const row = (rowTarget: LegendTarget, label: string, children: ReactNode) => (
    <IndicatorRow
      key={keyOf(rowTarget)}
      target={rowTarget}
      label={label}
      indicators={indicators}
      onIndicators={onIndicators}
      settingsFor={settingsFor}
      onSettings={(next, above = false) => {
        setSettingsFor(next)
        setUp(above)
      }}
      up={up}
    >
      {children}
    </IndicatorRow>
  )
  const inMain = target !== null && target !== 'rsi' && target !== 'macd'

  return (
    <>
      <Styles.Legend data-legend="" $top={LEGEND_PADDING} $raised={inMain}>
        <Styles.LegendRow data-legend-row="">
          <SymbolLogo symbol={info.symbol} size={18} />
          <Styles.LegendTitle>{title}</Styles.LegendTitle>
          {earnings && <Styles.LegendEarnings>{earnings}</Styles.LegendEarnings>}
          {dividend && <Styles.LegendEarnings>{dividend}</Styles.LegendEarnings>}
          {report && <Styles.LegendEarnings>{report}</Styles.LegendEarnings>}
          {bar &&
            PRICE_FIELDS.map(([label, field]) => (
              <Styles.LegendPair key={field}>
                <Styles.LegendLabel>{label}</Styles.LegendLabel>
                <Styles.LegendValue $color={barColor}>{formatPrice(bar[field], info.symbol)}</Styles.LegendValue>
              </Styles.LegendPair>
            ))}
          {bar && (
            <Styles.LegendValue $color={barColor}>
              {`${formatSigned(change, digits)} (${formatPercent(changePercent)})`}
            </Styles.LegendValue>
          )}
        </Styles.LegendRow>
        {bar &&
          indicators.volume.visible &&
          row(
            'volume',
            t('chart.legend.volume'),
            <>
              <Pair color={theme.ui.text}>{formatVolume(bar.volume)}</Pair>
              {volumeMa !== null && (
                <Pair label={t('chart.legend.ma')} color={theme.chart.volumeMa}>
                  {formatVolume(volumeMa)}
                </Pair>
              )}
            </>,
          )}
        {indicators.sma.map((item, index) => {
          const value = values?.smas[index] ?? null
          return row(
            { average: item.id },
            t('chart.legend.average', { name: item.kind === 'ema' ? 'EMA' : 'SMA', length: item.length }),
            value !== null && <Pair color={item.color}>{formatPrice(value, info.symbol)}</Pair>,
          )
        })}
        {indicators.bollinger.visible &&
          row(
            'bollinger',
            `BB ${indicators.bollinger.length} ${indicators.bollinger.multiplier}`,
            <>
              {bands?.upper != null && (
                <Pair label={t('chart.legend.upper')} color={theme.chart.band}>
                  {formatPrice(bands.upper, info.symbol)}
                </Pair>
              )}
              {bands?.basis != null && (
                <Pair label={t('chart.legend.middle')} color={theme.chart.bandBasis}>
                  {formatPrice(bands.basis, info.symbol)}
                </Pair>
              )}
              {bands?.lower != null && (
                <Pair label={t('chart.legend.lower')} color={theme.chart.band}>
                  {formatPrice(bands.lower, info.symbol)}
                </Pair>
              )}
            </>,
          )}
      </Styles.Legend>
      {showRsi && (
        <Styles.Legend data-legend="" $top={rsiPaneTop + LEGEND_PADDING} $raised={target === 'rsi'}>
          {row(
            'rsi',
            t('chart.legend.rsi', { length: indicators.rsi.length }),
            <>
              {rsi !== null && <Pair color={theme.chart.rsi}>{rsi.toFixed(2)}</Pair>}
              {indicators.rsi.showMa && rsiMa !== null && (
                <Pair label={t('chart.legend.ma')} color={theme.chart.rsiMa}>
                  {rsiMa.toFixed(2)}
                </Pair>
              )}
            </>,
          )}
        </Styles.Legend>
      )}
      {showMacd && (
        <Styles.Legend data-legend="" $top={macdPaneTop + LEGEND_PADDING} $raised={target === 'macd'}>
          {row(
            'macd',
            `MACD ${indicators.macd.fast} ${indicators.macd.slow} ${indicators.macd.signal}`,
            <>
              {macd?.histogram != null && (
                <Pair label={t('chart.legend.histogram')} color={histogramColor}>
                  {macd.histogram.toFixed(digits)}
                </Pair>
              )}
              {macd?.line != null && (
                <Pair label="MACD" color={theme.chart.macd}>
                  {macd.line.toFixed(digits)}
                </Pair>
              )}
              {macd?.signal != null && (
                <Pair label={t('chart.legend.signal')} color={theme.chart.macdSignal}>
                  {macd.signal.toFixed(digits)}
                </Pair>
              )}
            </>,
          )}
        </Styles.Legend>
      )}
    </>
  )
}
