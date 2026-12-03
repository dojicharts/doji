import { SYMBOL_PATTERN } from './symbols'
import type { AlertEvent } from './types'

export const MAX_ALERT_HISTORY = 100

// Two computers that watch the same price record the same crossing moments apart.
const SAME_CROSSING_MS = 2 * 60_000

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const toEvent = (raw: unknown): AlertEvent | null => {
  if (!isRecord(raw)) return null
  const { id, symbol, level, price, direction, at, text, label, telegram, told } = raw
  if (typeof id !== 'string' || !id || typeof symbol !== 'string' || !SYMBOL_PATTERN.test(symbol)) return null
  if (!isFiniteNumber(level) || !isFiniteNumber(price) || (direction !== 'up' && direction !== 'down')) return null
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null
  return {
    id,
    symbol,
    level,
    price,
    direction,
    at,
    text: typeof text === 'string' && text ? text : null,
    ...(typeof label === 'string' && label ? { label } : {}),
    ...(typeof telegram === 'string' && telegram ? { telegram } : {}),
    ...(told === true ? { told } : {}),
  }
}

// A receipt says what happened: a history written without it, as by a page that read it before, does not take it back.
export const keepingReceipts = (history: unknown, from: AlertEvent[]): unknown => {
  const told = new Set<unknown>(from.filter((event) => event.told).map((event) => event.id))
  if (told.size === 0 || !Array.isArray(history)) return history
  return history.map((entry: unknown) => (isRecord(entry) && told.has(entry.id) ? { ...entry, told: true } : entry))
}

export const withoutReceipts = (history: unknown): unknown =>
  Array.isArray(history)
    ? history.map((entry: unknown) => (isRecord(entry) ? Object.fromEntries(Object.entries(entry).filter(([name]) => name !== 'told')) : entry))
    : history

export const toAlertHistory = (raw: unknown): AlertEvent[] =>
  Array.isArray(raw)
    ? raw
        .map(toEvent)
        .filter((event): event is AlertEvent => event !== null)
        .slice(0, MAX_ALERT_HISTORY)
    : []

const asRecord = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})

export const momentOf = (event: unknown): number => Date.parse(String(asRecord(event).at)) || 0

export const sameCrossing = (a: unknown, b: unknown): boolean => {
  const [one, other] = [asRecord(a), asRecord(b)]
  const alike = ['symbol', 'direction', 'text', 'label'].every((name) => one[name] === other[name])
  // The level of a labelled alert follows an indicator, which each computer works out as the price moves.
  const level = one.label !== undefined || one.level === other.level
  return alike && level && Math.abs(momentOf(a) - momentOf(b)) <= SAME_CROSSING_MS
}

export const withHistory = (history: AlertEvent[], events: AlertEvent[]): AlertEvent[] => [...[...events].reverse(), ...history].slice(0, MAX_ALERT_HISTORY)
