import type { Translate } from '../../shared/i18n/translate'
import type { SymbolMetrics } from '../../shared/symbolMetrics'
import type { Earnings, Holding, Quote, WatchColumn } from '../../shared/types'
import { formatPercent, formatPrice } from '../chart/format'
import { dateFormat } from '../i18n/formats'
import { formatMoney, holdingGain } from './holdings'

export type ColumnCell = { text: string; title?: string }

export type CellSource = { symbol: string; metrics?: SymbolMetrics; earnings?: Earnings; holding?: Holding; quote?: Quote }

export const watchColumnName = (column: WatchColumn, t: Translate): { header: string; name: string } => ({
  header: t(`columns.${column}.header`),
  name: t(`columns.${column}.name`),
})

const MISSING: ColumnCell = { text: '—' }

const earningsCell = (earnings: Earnings | undefined, t: Translate): ColumnCell => {
  if (!earnings?.next) return MISSING
  const day = new Date(`${earnings.next}T00:00:00Z`)
  const mark = earnings.nextIsEstimate ? '~' : ''
  const short = dateFormat(t.language, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(day)
  const long = dateFormat(t.language, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(day)
  return { text: `${mark}${short}`, title: t('columns.earningsTitle', { date: `${mark}${long}` }) }
}

const gainCell = (column: 'gain' | 'gainValue', source: CellSource, t: Translate): ColumnCell => {
  const { holding, quote, symbol } = source
  if (!holding || !quote) return MISSING
  const gain = holdingGain(holding, quote.price)
  const title = t.plural('columns.sharesAt', holding.quantity, { price: formatPrice(holding.price, symbol) })
  return { text: column === 'gain' ? formatPercent(gain.percent) : formatMoney(gain.value, quote.currency), title }
}

export const columnCell = (column: WatchColumn, source: CellSource, t: Translate): ColumnCell => {
  const { symbol, metrics, earnings } = source
  if (column === 'gain' || column === 'gainValue') return gainCell(column, source, t)
  if (column === 'earnings') return earningsCell(earnings, t)
  if (column === 'rsi') return metrics?.rsi == null ? MISSING : { text: metrics.rsi.toFixed(1) }
  if (column === 'fromHigh') {
    if (metrics?.fromHighPercent == null) return MISSING
    const below = Math.abs(metrics.fromHighPercent).toFixed(2)
    return { text: formatPercent(metrics.fromHighPercent), title: t('columns.fromHighTitle', { percent: below }) }
  }
  if (column === 'relVolume') {
    if (metrics?.volumeRatio == null) return MISSING
    return { text: `${metrics.volumeRatio.toFixed(1)}×`, title: t('columns.relVolumeTitle', { ratio: metrics.volumeRatio.toFixed(2) }) }
  }
  const level = metrics?.level
  if (!level) return MISSING
  return { text: formatPercent(level.percent), title: t(`columns.levelTitle.${level.kind}`, { price: formatPrice(level.price, symbol) }) }
}
