import type { ReactNode } from 'react'
import {
  BAND_MAX_MULTIPLIER,
  BAND_MIN_MULTIPLIER,
  GAP_MAX_PERCENT,
  GAP_MIN_PERCENT,
  LEVELS_MAX_PER_SIDE,
  PROFILE_MAX_ROWS,
  PROFILE_MIN_ROWS,
  SMA_MAX_LENGTH,
  SMA_MIN_LENGTH,
} from '../../../shared/limits'
import type { MessageKey, Translate } from '../../../shared/i18n/translate'
import type { Indicators, PatternKind, SmaConfig } from '../../../shared/types'
import { INDICATOR_LABELS, type IndicatorId, averageName } from '../../domain/indicatorList'
import { SMA_WIDTHS } from '../../domain/smaConfig'
import { useT } from '../../i18n/LanguageContext'
import { ColorPalette } from '../ColorPalette'
import { SegmentedControl } from '../SegmentedControl'
import { NumberField } from '../TopBar/NumberField'
import * as Styles from './styles'

export type SettingsTarget = IndicatorId | { average: string }

type IndicatorSettingsProps = {
  target: SettingsTarget
  indicators: Indicators
  onIndicators: (indicators: Indicators) => void
}

const RSI_MIN_LENGTH = 2
const RSI_MAX_LENGTH = 100

const PATTERN_KINDS: [PatternKind, MessageKey][] = [
  ['doji', 'studies.pattern.doji'],
  ['hammer', 'studies.pattern.hammer'],
  ['shootingStar', 'studies.pattern.shootingStar'],
  ['bullishEngulfing', 'studies.pattern.bullishEngulfing'],
  ['bearishEngulfing', 'studies.pattern.bearishEngulfing'],
]

const MACD_FIELDS = [
  ['fast', 'studies.macd.fast', 'studies.macd.fastLength'],
  ['slow', 'studies.macd.slow', 'studies.macd.slowLength'],
  ['signal', 'studies.macd.signal', 'studies.macd.signalLength'],
] as const

// What an indicator is called in a title or in the name of a button.
export const settingsName = (target: SettingsTarget, indicators: Indicators, t: Translate): string => {
  if (typeof target === 'string') return t(INDICATOR_LABELS[target])
  const item = indicators.sma.find((other) => other.id === target.average)
  return item ? averageName(item) : ''
}

export const IndicatorSettings = ({ target, indicators, onIndicators }: IndicatorSettingsProps) => {
  const t = useT()
  const { bollinger, macd, volumeProfile, levels, patterns, gaps, volumeMa, rsi } = indicators

  const patch = <K extends 'bollinger' | 'macd' | 'volumeProfile' | 'levels' | 'patterns' | 'gaps' | 'volumeMa' | 'rsi'>(
    key: K,
    change: Partial<Indicators[K]>,
  ) => onIndicators({ ...indicators, [key]: { ...indicators[key], ...change } })

  const patchAverage = (id: string, change: Partial<SmaConfig>) =>
    onIndicators({ ...indicators, sma: indicators.sma.map((item) => (item.id === id ? { ...item, ...change } : item)) })

  const toggleKind = (kind: PatternKind, on: boolean) =>
    patch('patterns', {
      kinds: PATTERN_KINDS.map(([option]) => option).filter((option) => (option === kind ? on : patterns.kinds.includes(option))),
    })

  const field = (label: string, control: ReactNode, key?: string) => (
    <Styles.Field key={key}>
      <Styles.Label>{label}</Styles.Label>
      {control}
    </Styles.Field>
  )

  if (typeof target === 'object') {
    const item = indicators.sma.find((other) => other.id === target.average)
    if (!item) return null
    const name = averageName(item)
    const id = item.id
    const kind = item.kind
    return (
      <Styles.Fields>
        <Styles.Field>
          <Styles.TypeField>
            <SegmentedControl
              label={t('indicators.averageType', { name })}
              value={kind === 'ema' ? 'ema' : 'sma'}
              options={[
                { value: 'sma', label: 'SMA' },
                { value: 'ema', label: 'EMA' },
              ]}
              onChange={(next) => {
                const { kind: _was, ...rest } = item
                onIndicators({
                  ...indicators,
                  sma: indicators.sma.map((other) => (other.id === id ? (next === 'ema' ? { ...rest, kind: 'ema' as const } : rest) : other)),
                })
              }}
            />
          </Styles.TypeField>
        </Styles.Field>
        {field(
          t('topBar.length'),
          <NumberField
            label={t('indicators.averageLength', { name })}
            value={item.length}
            min={SMA_MIN_LENGTH}
            max={SMA_MAX_LENGTH}
            onChange={(length) => patchAverage(id, { length })}
          />,
        )}
        <Styles.Block>
          <Styles.Caption>{t('indicators.color')}</Styles.Caption>
          <ColorPalette
            value={item.color}
            onPick={(color) => patchAverage(id, { color })}
            nameOf={(color) => t('indicators.colorOf', { color, name })}
            otherLabel={t('indicators.otherColor', { name })}
          />
        </Styles.Block>
        <Styles.Block>
          <Styles.Caption>{t('indicators.width')}</Styles.Caption>
          <Styles.Widths>
            {SMA_WIDTHS.map((width) => {
              const label = t('indicators.widthOf', { width, name })
              return (
                <Styles.WidthButton
                  key={width}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={item.width === width}
                  onClick={() => patchAverage(id, { width })}
                >
                  <Styles.WidthSample $width={width} />
                </Styles.WidthButton>
              )
            })}
          </Styles.Widths>
        </Styles.Block>
      </Styles.Fields>
    )
  }

  switch (target) {
    case 'bollinger':
      return (
        <Styles.Fields>
          {field(
            t('studies.length'),
            <NumberField
              label={t('studies.bollinger.length')}
              value={bollinger.length}
              min={SMA_MIN_LENGTH}
              max={SMA_MAX_LENGTH}
              onChange={(length) => patch('bollinger', { length })}
            />,
          )}
          {field(
            t('studies.multiplier'),
            <NumberField
              label={t('studies.bollinger.multiplier')}
              value={bollinger.multiplier}
              min={BAND_MIN_MULTIPLIER}
              max={BAND_MAX_MULTIPLIER}
              decimal
              onChange={(multiplier) => patch('bollinger', { multiplier })}
            />,
          )}
        </Styles.Fields>
      )
    case 'levels':
      return (
        <Styles.Fields>
          {field(
            t('studies.perSide'),
            <NumberField
              label={t('studies.levelsPerSide')}
              value={levels.perSide}
              min={1}
              max={LEVELS_MAX_PER_SIDE}
              onChange={(perSide) => patch('levels', { perSide })}
            />,
          )}
        </Styles.Fields>
      )
    case 'volumeProfile':
      return (
        <Styles.Fields>
          {field(
            t('studies.rows'),
            <NumberField
              label={t('studies.volumeProfileRows')}
              value={volumeProfile.rows}
              min={PROFILE_MIN_ROWS}
              max={PROFILE_MAX_ROWS}
              onChange={(rows) => patch('volumeProfile', { rows })}
            />,
          )}
        </Styles.Fields>
      )
    case 'gaps':
      return (
        <Styles.Fields>
          {field(
            t('studies.minimumPercent'),
            <NumberField
              label={t('studies.minimumGap')}
              value={gaps.minPercent}
              min={GAP_MIN_PERCENT}
              max={GAP_MAX_PERCENT}
              decimal
              onChange={(minPercent) => patch('gaps', { minPercent })}
            />,
          )}
        </Styles.Fields>
      )
    case 'volume':
      return (
        <Styles.Fields>
          <Styles.Check>
            <input type="checkbox" checked={volumeMa.visible} onChange={(event) => patch('volumeMa', { visible: event.target.checked })} />
            <Styles.Label>{t('topBar.volumeMa')}</Styles.Label>
          </Styles.Check>
          {volumeMa.visible &&
            field(
              t('topBar.length'),
              <NumberField
                label={t('topBar.volumeMaLength')}
                value={volumeMa.length}
                min={SMA_MIN_LENGTH}
                max={SMA_MAX_LENGTH}
                onChange={(length) => patch('volumeMa', { length })}
              />,
            )}
        </Styles.Fields>
      )
    case 'rsi':
      return (
        <Styles.Fields>
          {field(
            t('topBar.length'),
            <NumberField
              label={t('topBar.length')}
              value={rsi.length}
              min={RSI_MIN_LENGTH}
              max={RSI_MAX_LENGTH}
              onChange={(length) => patch('rsi', { length })}
            />,
          )}
          <Styles.Check>
            <input type="checkbox" checked={rsi.showMa} onChange={(event) => patch('rsi', { showMa: event.target.checked })} />
            <Styles.Label>{t('topBar.rsiMa')}</Styles.Label>
          </Styles.Check>
        </Styles.Fields>
      )
    case 'macd':
      return (
        <Styles.Fields>
          {MACD_FIELDS.map(([name, title, label]) =>
            field(
              t(title),
              <NumberField
                label={t(label)}
                value={macd[name]}
                min={SMA_MIN_LENGTH}
                max={SMA_MAX_LENGTH}
                onChange={(length) => patch('macd', { [name]: length })}
              />,
              name,
            ),
          )}
        </Styles.Fields>
      )
    case 'patterns':
      return (
        <Styles.Fields>
          {PATTERN_KINDS.map(([kind, label]) => (
            <Styles.Check key={kind}>
              <input type="checkbox" checked={patterns.kinds.includes(kind)} onChange={(event) => toggleKind(kind, event.target.checked)} />
              <Styles.Label>{t(label)}</Styles.Label>
            </Styles.Check>
          ))}
        </Styles.Fields>
      )
    default:
      return null
  }
}
