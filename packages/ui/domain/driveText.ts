// How what is told of Google Drive writes its times and counts.
import type { Translate } from '../../shared/i18n/translate'
import type { GoogleSummary } from '../api/client'
import { dateFormat } from '../i18n/formats'

export const dateText = (t: Translate, iso: string): string =>
  dateFormat(t.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))

// What a copy of the settings holds, and when it last changed.
export const summaryText = (t: Translate, { lists, symbols, drawings, changedAt }: GoogleSummary): string => {
  const holds = [t.plural('counts.list', lists), t.plural('counts.symbol', symbols), t.plural('counts.drawing', drawings)].join(', ')
  return `${holds}${changedAt ? ` · ${dateText(t, changedAt)}` : ''}`
}
