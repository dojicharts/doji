import type { AppState, Drawing } from './types'

const APART = ['version', 'rev', 'lines', 'notes'] as const

type Setting = Exclude<keyof AppState, (typeof APART)[number]>

type BySymbol = { lines?: Record<string, Drawing[]>; notesBySymbol?: Record<string, string> }

export type StateChanges = Partial<Pick<AppState, Setting | 'notes'>> & BySymbol

const isSetting = (key: string): key is Setting => !(APART as readonly string[]).includes(key)

const changedBySymbol = <Part>(saved: Record<string, Part>, current: Record<string, Part>, none: Part): Record<string, Part> => {
  const symbols = [...new Set([...Object.keys(saved), ...Object.keys(current)])]
  return Object.fromEntries(symbols.filter((symbol) => current[symbol] !== saved[symbol]).map((symbol) => [symbol, current[symbol] ?? none]))
}

const bySymbol = (lines: Record<string, Drawing[]>, notesBySymbol: Record<string, string>): BySymbol => ({
  ...(Object.keys(lines).length > 0 ? { lines } : {}),
  ...(Object.keys(notesBySymbol).length > 0 ? { notesBySymbol } : {}),
})

export const changesSince = (saved: AppState, current: AppState): StateChanges => {
  const changedSettings = Object.keys(current).filter((key): key is Setting => isSetting(key) && current[key] !== saved[key])
  const parts: StateChanges = Object.fromEntries(changedSettings.map((key) => [key, current[key]]))
  return { ...parts, ...bySymbol(changedBySymbol(saved.lines, current.lines, []), changedBySymbol(saved.notes, current.notes, '')) }
}

// The changes that give the current state over any of the bases, as far as changes can tell.
export const changesSinceAny = (bases: AppState[], current: AppState): StateChanges => {
  const found = bases.map((base) => changesSince(base, current))
  const parts: StateChanges = Object.assign({}, ...found)
  const lines: Record<string, Drawing[]> = Object.assign({}, ...found.map((changes) => changes.lines))
  const notes: Record<string, string> = Object.assign({}, ...found.map((changes) => changes.notesBySymbol))
  return { ...parts, ...bySymbol(lines, notes) }
}

const merged = <Part extends { length: number }>(kept: Record<string, Part>, changed: Record<string, Part> | undefined): Record<string, Part> =>
  Object.fromEntries(Object.entries({ ...kept, ...changed }).filter(([, part]) => part.length > 0))

export const applyChanges = (state: AppState, changes: StateChanges): AppState => {
  const { lines, notesBySymbol, ...parts } = changes
  const next = { ...state, ...parts, lines: merged(state.lines, lines) }
  return notesBySymbol ? { ...next, notes: merged(next.notes, notesBySymbol) } : next
}
