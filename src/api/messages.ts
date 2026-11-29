// What doji says as it happens, read the same however it arrives.
import type { AlertEvent, LiveTick, TickSession } from '../../shared/types'

export const MAX_READER_SYMBOLS = 200

const SESSIONS: TickSession[] = ['pre', 'regular', 'post']

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const isTick = (value: unknown): value is LiveTick => {
  const tick = value as Partial<LiveTick> | null
  return (
    typeof tick === 'object' &&
    tick !== null &&
    typeof tick.symbol === 'string' &&
    isNumber(tick.price) &&
    isNumber(tick.change) &&
    isNumber(tick.changePercent) &&
    isNumber(tick.time) &&
    SESSIONS.includes(tick.session as TickSession) &&
    (tick.volume === null || isNumber(tick.volume))
  )
}

const isAlert = (value: unknown): value is AlertEvent => {
  const alert = value as Partial<AlertEvent> | null
  return (
    typeof alert === 'object' &&
    alert !== null &&
    typeof alert.id === 'string' &&
    typeof alert.symbol === 'string' &&
    typeof alert.level === 'number' &&
    typeof alert.price === 'number' &&
    (alert.direction === 'up' || alert.direction === 'down') &&
    typeof alert.at === 'string'
  )
}

const listIn = (data: unknown): unknown[] | null => {
  try {
    const parsed: unknown = typeof data === 'string' ? JSON.parse(data) : null
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

export const readTicks = (data: unknown): LiveTick[] => listIn(data)?.filter(isTick) ?? []

// Null for a message that holds no list at all, which says nothing, not even that nothing fired.
export const readAlerts = (data: unknown): AlertEvent[] | null => listIn(data)?.filter(isAlert) ?? null
