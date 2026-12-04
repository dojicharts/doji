import { isArmed } from '../../shared/alerts'
import type { Translate } from '../../shared/i18n/translate'
import { symbolsOf } from '../../shared/listItems'
import { holdsLists, normalizeState } from '../../shared/normalizeState'
import { STATE_FORMAT, holdsOf, unreadFields } from '../../shared/stateDoc'
import type { AppState } from '../../shared/types'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const readJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export const configFileName = (day: string): string => `doji-config-${day}.json`

export const serializeConfig = (state: AppState): string => {
  const { rev: _rev, ...content } = state
  return JSON.stringify(content, null, 2)
}

// What a file chosen to import holds. `unread`: the settings it states that doji cannot read in full; what cannot be read is left out.
export type ConfigRead =
  | { kind: 'config'; config: AppState; unread: string[] }
  | { kind: 'invalid' }
  | { kind: 'newer' }

export const readConfig = (text: string): ConfigRead => {
  const raw = readJson(text)
  if (!isRecord(raw)) return { kind: 'invalid' }
  if (holdsOf(raw) > STATE_FORMAT) return { kind: 'newer' }
  if (!holdsLists(raw) || !isRecord(raw.lines)) return { kind: 'invalid' }
  return { kind: 'config', config: normalizeState(raw), unread: unreadFields(raw) }
}

export type ConfigSummary = { lists: number; symbols: number; drawings: number; alerts: number; notes: number; positions: number }

export const summaryOfConfig = (state: AppState): ConfigSummary => {
  const drawings = Object.values(state.lines).flat()
  return {
    lists: state.watchlists.length,
    symbols: new Set(state.watchlists.flatMap((list) => symbolsOf(list.items).map((item) => item.symbol))).size,
    drawings: drawings.length,
    alerts:
      drawings.filter(isArmed).length +
      Object.values(state.indicatorAlerts).reduce((sum, alerts) => sum + alerts.filter((alert) => alert.armed).length, 0),
    notes: Object.keys(state.notes).length,
    positions: Object.keys(state.holdings).length,
  }
}

export const configSummaryText = (t: Translate, { lists, symbols, drawings, alerts, notes, positions }: ConfigSummary): string =>
  [
    t.plural('counts.list', lists),
    t.plural('counts.symbol', symbols),
    t.plural('counts.drawing', drawings),
    t.plural('counts.alert', alerts),
    t.plural('counts.note', notes),
    t.plural('counts.position', positions),
  ].join(', ')
