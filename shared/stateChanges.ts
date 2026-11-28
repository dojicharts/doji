import type { AppState, Drawing } from './types'

const PARTS = [
  'theme',
  'symbol',
  'timeframe',
  'watchlists',
  'activeWatchlistId',
  'indicators',
  'chart',
  'listWidth',
  'notes',
  'secondChart',
  'watchlistSort',
] as const

type Part = (typeof PARTS)[number]

export type StateChanges = Partial<Pick<AppState, Part>> & { lines?: Record<string, Drawing[]> }

export const changesSince = (saved: AppState, current: AppState): StateChanges => {
  const parts = Object.fromEntries(PARTS.filter((part) => current[part] !== saved[part]).map((part) => [part, current[part]]))
  const symbols = [...new Set([...Object.keys(saved.lines), ...Object.keys(current.lines)])]
  const changed = symbols.filter((symbol) => current.lines[symbol] !== saved.lines[symbol])
  if (changed.length === 0) return parts
  return { ...parts, lines: Object.fromEntries(changed.map((symbol) => [symbol, current.lines[symbol] ?? []])) }
}

// The changes that give the current state over any of the bases, as far as changes can tell.
export const changesSinceAny = (bases: AppState[], current: AppState): StateChanges => {
  const found = bases.map((base) => changesSince(base, current))
  const parts: StateChanges = Object.assign({}, ...found)
  const lines: Record<string, Drawing[]> = Object.assign({}, ...found.map((changes) => changes.lines))
  return Object.keys(lines).length === 0 ? parts : { ...parts, lines }
}

export const applyChanges = (state: AppState, changes: StateChanges): AppState => {
  const { lines, ...parts } = changes
  const merged = Object.entries({ ...state.lines, ...lines }).filter(([, list]) => list.length > 0)
  return { ...state, ...parts, lines: Object.fromEntries(merged) }
}
