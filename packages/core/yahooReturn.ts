import { isArmed } from '../shared/alerts'
import type { AppState, Drawing, IndicatorAlert, SmaConfig } from '../shared/types'

export type SetAlert = { symbol: string; id: string }

type Placed = { id: string; place: string }

// What decides where the levels of a line are.
export const LEVEL_FIELDS = ['kind', 'value', 'from', 'p1', 'p2', 'date', 'extendRight', 'target', 'stop', 'currency']

const armedLines = (drawings: Drawing[] = []): Placed[] =>
  drawings.filter(isArmed).map((drawing) => ({ id: drawing.id, place: JSON.stringify(drawing, LEVEL_FIELDS) }))

// A day's move is not a crossing from an earlier price, so those alerts are left out.
const armedCrossings = (alerts: IndicatorAlert[] = [], averages: SmaConfig[] = []): Placed[] =>
  alerts
    .filter((alert) => alert.armed && alert.kind !== 'move')
    .map((alert) => {
      const average = averages.find((candidate) => candidate.id === alert.averageId)
      return { id: alert.id, place: JSON.stringify([alert.kind, alert.value, alert.averageId, average?.length, average?.kind]) }
    })

const notAsBefore = (symbol: string, before: Placed[], next: Placed[]): SetAlert[] => {
  const known = new Map(before.map((alert) => [alert.id, alert.place]))
  return next.filter((alert) => known.get(alert.id) !== alert.place).map(({ id }) => ({ symbol, id }))
}

// The lines `next` has armed that `before` did not, or not at the same place.
export const linesSet = (before: AppState | null, next: AppState): SetAlert[] =>
  Object.entries(next.lines).flatMap(([symbol, drawings]) => notAsBefore(symbol, armedLines(before?.lines[symbol]), armedLines(drawings)))

// The same for the alerts on a crossing of the RSI or of an average.
export const crossingsSet = (before: AppState | null, next: AppState): SetAlert[] =>
  Object.entries(next.indicatorAlerts).flatMap(([symbol, alerts]) =>
    notAsBefore(
      symbol,
      armedCrossings(before?.indicatorAlerts[symbol], before?.indicators.sma),
      armedCrossings(alerts, next.indicators.sma),
    ),
  )

// Alerts are judged with Yahoo's prices alone. Once a backup has priced a symbol, the user has seen what Yahoo's last
// price does not tell: an alert set, moved or switched on since that price is not judged against it, and starts at the
// next one. An alert that stayed as it was still is, so a line crossed meanwhile is announced.
export type ReturnGuard = {
  saved: (before: AppState | null, next: AppState) => void
  backedUp: (symbol: string) => void
  // Symbols that nothing watched until now: that a backup priced them before says nothing of the alerts they get.
  startedWatching: (symbols: string[]) => void
  // The alerts that prices of Yahoo for these symbols must not announce. With new ones, the symbols start over.
  held: (symbols: string[], isNew: boolean) => ReadonlySet<string>
}

export const createReturnGuard = (): ReturnGuard => {
  const backed = new Set<string>()
  // Per symbol, the alerts set since its last new price of Yahoo.
  const setSince = new Map<string, Set<string>>()

  const saved = (before: AppState | null, next: AppState): void => {
    ;[...linesSet(before, next), ...crossingsSet(before, next)].forEach(({ symbol, id }) => {
      setSince.set(symbol, (setSince.get(symbol) ?? new Set()).add(id))
    })
  }

  const backedUp = (symbol: string): void => {
    backed.add(symbol)
  }

  const startedWatching = (symbols: string[]): void => {
    symbols.forEach((symbol) => backed.delete(symbol))
  }

  const held = (symbols: string[], isNew: boolean): ReadonlySet<string> => {
    const ids = new Set(symbols.filter((symbol) => backed.has(symbol)).flatMap((symbol) => [...(setSince.get(symbol) ?? [])]))
    if (isNew) {
      symbols.forEach((symbol) => {
        backed.delete(symbol)
        setSince.delete(symbol)
      })
    }
    return ids
  }

  return { saved, backedUp, startedWatching, held }
}
