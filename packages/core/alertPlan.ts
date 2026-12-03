import { isArmed } from '../shared/alerts'
import { indicatorLabel } from '../shared/indicatorAlerts'
import { canAlert, isTrend } from '../shared/drawings'
import type { AlertEvent, AppState, Drawing, IndicatorAlert, LinePoint, SmaConfig } from '../shared/types'
import { LEVEL_FIELDS } from './yahooReturn'

export type PlannedLine = {
  symbol: string
  id: string
  place: string
  kind: 'trend' | 'hline' | 'position'
  value?: number
  from?: string
  p1?: LinePoint
  p2?: LinePoint
  extendRight?: boolean
  target?: number
  stop?: number
  repeat: boolean
  until?: string
  firedOn?: string
  text: string | null
}

export type PlannedIndicator = {
  symbol: string
  id: string
  place: string
  kind: 'rsi' | 'average' | 'move'
  value: number
  averageId?: string
  armed: boolean
  label: string
}

export type PlannedAverage = { id: string; kind: 'sma' | 'ema'; length: number }

export type AlertPlan = { chat: string | null; lines: PlannedLine[]; indicators: PlannedIndicator[]; averages: PlannedAverage[] }

export type FiredElsewhere = { event: AlertEvent; drawingId?: string; alertId?: string; day: string }

const lineOf = (symbol: string, drawing: Drawing): PlannedLine | null => {
  if (!canAlert(drawing) || !isArmed(drawing) || drawing.currency) return null
  const common = {
    symbol,
    id: drawing.id,
    place: JSON.stringify(drawing, LEVEL_FIELDS),
    repeat: drawing.alertRepeat === true,
    ...(drawing.alertUntil === undefined ? {} : { until: drawing.alertUntil }),
    ...(drawing.alertFiredOn === undefined ? {} : { firedOn: drawing.alertFiredOn }),
  }
  const text = 'text' in drawing && drawing.text ? drawing.text : null
  if (drawing.kind === 'hline') {
    return { ...common, kind: 'hline', value: drawing.value, ...(drawing.from ? { from: drawing.from } : {}), text }
  }
  if (drawing.kind === 'position') {
    return { ...common, kind: 'position', p1: drawing.p1, target: drawing.target, stop: drawing.stop, text }
  }
  if (isTrend(drawing)) {
    return { ...common, kind: 'trend', p1: drawing.p1, p2: drawing.p2, extendRight: drawing.extendRight, text }
  }
  return null
}

const placeOf = (alert: IndicatorAlert, averages: SmaConfig[]): string => {
  const average = averages.find((candidate) => candidate.id === alert.averageId)
  return JSON.stringify([alert.kind, alert.value, alert.averageId, average?.length, average?.kind])
}

const indicatorOf = (symbol: string, alert: IndicatorAlert, averages: SmaConfig[]): PlannedIndicator => ({
  symbol,
  id: alert.id,
  place: placeOf(alert, averages),
  kind: alert.kind,
  value: alert.value,
  ...(alert.averageId === undefined ? {} : { averageId: alert.averageId }),
  armed: alert.armed,
  label: indicatorLabel(alert, averages),
})

export const planOf = (state: AppState, chat: string | null): AlertPlan => {
  const lines = Object.entries(state.lines).flatMap(([symbol, drawings]) =>
    drawings.flatMap((drawing) => {
      const line = lineOf(symbol, drawing)
      return line ? [line] : []
    }),
  )
  const indicators = Object.entries(state.indicatorAlerts)
    .filter(([, alerts]) => alerts.some((alert) => alert.armed))
    .flatMap(([symbol, alerts]) => alerts.map((alert) => indicatorOf(symbol, alert, state.indicators.sma)))
  const used = new Set(indicators.flatMap((indicator) => (indicator.averageId === undefined ? [] : [indicator.averageId])))
  const averages = state.indicators.sma
    .filter((config) => used.has(config.id))
    .map((config): PlannedAverage => ({ id: config.id, kind: config.kind === 'ema' ? 'ema' : 'sma', length: config.length }))
  return { chat, lines, indicators, averages }
}
