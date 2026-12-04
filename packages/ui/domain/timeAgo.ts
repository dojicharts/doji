import type { Translate } from '../../shared/i18n/translate'
import { dateFormat } from '../i18n/formats'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const WEEK = 7 * DAY

export const timeAgo = (time: number, now: number, t: Translate): string => {
  const elapsed = Math.max(now - time, 0)
  if (elapsed < MINUTE) return t('timeAgo.now')
  if (elapsed < HOUR) return t('timeAgo.minutes', { count: Math.floor(elapsed / MINUTE) })
  if (elapsed < DAY) return t('timeAgo.hours', { count: Math.floor(elapsed / HOUR) })
  if (elapsed < WEEK) return t('timeAgo.days', { count: Math.floor(elapsed / DAY) })
  return dateFormat(t.language, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(time))
}
