import type { AppState, Drawing } from './types'

// Neither of these is a setting, and the lines are told apart symbol by symbol.
const APART = ['version', 'rev', 'lines'] as const

type Setting = Exclude<keyof AppState, (typeof APART)[number]>

export type StateChanges = Partial<Pick<AppState, Setting>> & { lines?: Record<string, Drawing[]> }

const isSetting = (key: string): key is Setting => !(APART as readonly string[]).includes(key)

export const changesSince = (saved: AppState, current: AppState): StateChanges => {
  const changedSettings = Object.keys(current).filter((key): key is Setting => isSetting(key) && current[key] !== saved[key])
  const parts: StateChanges = Object.fromEntries(changedSettings.map((key) => [key, current[key]]))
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
