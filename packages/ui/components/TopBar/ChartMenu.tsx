import type { ReactNode } from 'react'
import type { ChartCurrency, ChartSettings, CursorMode, ScaleMode } from '../../../shared/types'
import type { MessageKey } from '../../../shared/i18n/translate'
import { useT } from '../../i18n/LanguageContext'
import { SegmentedControl, type SegmentedOption } from '../SegmentedControl'
import { CrosshairIcon, MagnetIcon, MagnetOhlcIcon } from './chartIcons'
import * as Styles from './styles'

type ChartMenuProps = { chart: ChartSettings; onChart: (chart: ChartSettings) => void }

const CURSOR_FACES: [CursorMode, MessageKey, () => ReactNode][] = [
  ['normal', 'topBar.cursor.free', CrosshairIcon],
  ['magnet', 'topBar.cursor.magnet', MagnetIcon],
  ['magnetOhlc', 'topBar.cursor.magnetOhlc', MagnetOhlcIcon],
]

const CURRENCIES: [ChartCurrency, MessageKey][] = [
  ['original', 'topBar.currency.original'],
  ['EUR', 'topBar.currency.eur'],
]

export const ChartMenu = ({ chart, onChart }: ChartMenuProps) => {
  const t = useT()
  const scales: SegmentedOption<ScaleMode>[] = [
    { value: 'normal', label: t('topBar.scale.normal') },
    { value: 'log', label: t('topBar.scale.log'), face: t('topBar.scale.short.log') },
    { value: 'percent', label: t('topBar.scale.percent'), face: '%' },
    { value: 'indexed', label: t('topBar.scale.indexed'), face: t('topBar.scale.short.indexed') },
  ]
  const cursors: SegmentedOption<CursorMode>[] = CURSOR_FACES.map(([value, label, Icon]) => ({ value, label: t(label), face: <Icon /> }))
  const currencies: SegmentedOption<ChartCurrency>[] = CURRENCIES.map(([value, label]) => ({ value, label: t(label) }))

  return (
    <>
      <Styles.MenuSection $first>{t('topBar.priceScale')}</Styles.MenuSection>
      <Styles.ControlRow>
        <SegmentedControl label={t('topBar.priceScale')} value={chart.scale} options={scales} onChange={(scale) => onChart({ ...chart, scale })} />
      </Styles.ControlRow>
      <Styles.MenuRow>
        <input type="checkbox" checked={chart.invert} onChange={(event) => onChart({ ...chart, invert: event.target.checked })} />
        <Styles.RowLabel>{t('topBar.invertScale')}</Styles.RowLabel>
      </Styles.MenuRow>
      <Styles.MenuSection>{t('topBar.cursor')}</Styles.MenuSection>
      <Styles.ControlRow>
        <SegmentedControl label={t('topBar.cursor')} value={chart.cursor} options={cursors} onChange={(cursor) => onChart({ ...chart, cursor })} />
      </Styles.ControlRow>
      <Styles.MenuSection>{t('topBar.currency')}</Styles.MenuSection>
      <Styles.ControlRow>
        <SegmentedControl label={t('topBar.currency')} value={chart.currency} options={currencies} onChange={(currency) => onChart({ ...chart, currency })} />
      </Styles.ControlRow>
    </>
  )
}
