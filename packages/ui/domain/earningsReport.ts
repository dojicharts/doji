import { mondayOf, monthStartOf } from '../../shared/dates'
import type { Translate } from '../../shared/i18n/translate'
import type { Bar, Earnings, EarningsResult, Timeframe } from '../../shared/types'
import { formatPercent, formatSigned } from '../chart/format'

export type Report = EarningsResult & { date: string }

const PERIOD: Record<Timeframe, (date: string) => string> = { D: (date) => date, W: mondayOf, M: monthStartOf }

export const reportOfBar = (earnings: Earnings | null, bars: Pick<Bar, 'time'>[], index: number, timeframe: Timeframe): Report | null => {
  const bar = bars[index]
  if (!earnings || !bar) return null
  const period = PERIOD[timeframe](bar.time)
  const date = earnings.past.find((day) => PERIOD[timeframe](day) === period)
  const result = date ? earnings.results?.[date] : undefined
  return date && result ? { date, ...result } : null
}

const eps = (value: number): string => formatSigned(value).replace(/^\+/, '')

export const reportLabel = (report: Report, t: Translate): string => {
  if (report.estimate === null) return t('earnings.actual', { actual: eps(report.actual) })
  const surprise = report.estimate === 0 ? null : ((report.actual - report.estimate) / Math.abs(report.estimate)) * 100
  const tail = surprise === null ? '' : ` (${formatPercent(surprise)})`
  return t('earnings.versus', { actual: eps(report.actual), estimate: eps(report.estimate), surprise: tail })
}
