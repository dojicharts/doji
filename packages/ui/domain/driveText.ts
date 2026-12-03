// How what is told of Google Drive writes its times and counts.
import type { GoogleSummary } from '../api/client'

export const dateText = (iso: string): string => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })

export const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`

// What a copy of the settings holds, and when it last changed.
export const summaryText = ({ lists, symbols, drawings, changedAt }: GoogleSummary): string => {
  const holds = [counted(lists, 'list'), counted(symbols, 'symbol'), counted(drawings, 'drawing')].join(', ')
  return `${holds}${changedAt ? ` · ${dateText(changedAt)}` : ''}`
}
