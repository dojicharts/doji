import { FORMER_THEMES, normalizeState } from './normalizeState'
import { STATE_SHAPE, type Shape, VALUE, isRecord } from './stateShape'
import { type AppState, DEFAULT_STATE } from './types'

// Goes up whenever the saved state gains fields or kinds that an older doji would drop, or stops writing a field
// that an older doji demands in the files of its own format.
export const STATE_FORMAT = 5

// The settings of a file, apart from what it keeps about itself. `holds` is the newest format whose content they may
// have, or 0 for a file that does not say. Content newer than this doji is kept as it came.
export type StateDoc = { holds: number; fields: Record<string, unknown> }

// The doji that wrote a copy.
export type Writer = { format: number; version: string }

export type OtherDoji = 'newer' | 'older'

const BOOKKEEPING = ['rev', 'savedOn', 'lineage', 'doji']
// Old versions kept a single list under this name.
const FORMER_FIELD = 'watchlist'
const KNOWN = new Set([...Object.keys(DEFAULT_STATE), FORMER_FIELD, ...BOOKKEEPING])

export const omit = (record: object, names: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(record).filter(([name]) => !names.includes(name)))

const stampOf = (raw: unknown): Record<string, unknown> => (isRecord(raw) && isRecord(raw.doji) ? raw.doji : {})

export const holdsOf = (raw: unknown): number => {
  const { holds } = stampOf(raw)
  return typeof holds === 'number' && Number.isInteger(holds) && holds > 0 ? holds : 0
}

export const writerOf = (raw: unknown): Writer | null => {
  const { format, version } = stampOf(raw)
  return typeof format === 'number' && typeof version === 'string' ? { format, version } : null
}

// Which upload a copy is and what it comes from. Each run of doji numbers its uploads: `seen` has the last one of each
// run that went into this copy, its own included. `steps` tells where each of those comes in the order of all uploads:
// after every upload it was made from. `cut` is the latest step among the runs left out of `seen`, here or in a copy
// this one was made from. `builtOn` are the checksums, shortened, of the copies whose settings this one has, the latest
// first: those written over one after another to reach it, and those merged back into it after being written over.
// Unlike `seen`, it names none that the writer had seen and left aside, as when a version was put back. `untold` are
// the hashes of the copies it was made over that tell none of this, as those of an earlier doji, latest first.
// `overEarlier` is the latest upload, going back along the copies each was written over, that was made from one of
// those.
export type Made = {
  by: string
  seen: Map<string, number>
  steps: Map<string, number>
  builtOn: string[]
  untold: string[]
  overEarlier?: string
  cut?: number
}

const textsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((text): text is string => typeof text === 'string') : []

// Null for a copy that does not say.
export const madeOf = (raw: unknown): Made | null => {
  const { by, seen, builtOn, untold, overEarlier, cut } = stampOf(raw)
  const entries = textsIn(seen).map((entry) => entry.split(' '))
  const numbered = entries.filter(([, upload]) => Number(upload) > 0)
  const uploads = new Map(numbered.map(([run, upload]) => [run, Number(upload)]))
  if (typeof by !== 'string' || !uploads.has(by)) return null
  const placed = numbered.filter(([, , step]) => Number.isInteger(Number(step)) && Number(step) > 0)
  const steps = new Map(placed.map(([run, , step]) => [run, Number(step)]))
  return {
    by,
    seen: uploads,
    steps,
    builtOn: textsIn(builtOn),
    untold: textsIn(untold),
    ...(typeof overEarlier === 'string' ? { overEarlier } : {}),
    ...(typeof cut === 'number' && Number.isInteger(cut) && cut >= 0 ? { cut } : {}),
  }
}

// A copy that names no writer comes from a doji that kept none.
export const otherDojiOf = (writer: Writer | null, version: string): OtherDoji | null => {
  if (!writer) return 'older'
  const order = writer.format - STATE_FORMAT || writer.version.localeCompare(version, 'en', { numeric: true })
  if (order === 0) return null
  return order > 0 ? 'newer' : 'older'
}

export const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((value, index) => same(value, b[index]))
  if (!isRecord(a) || !isRecord(b)) return false
  const names = Object.keys(a)
  return names.length === Object.keys(b).length && names.every((name) => Object.hasOwn(b, name) && same(a[name], b[name]))
}

export const knownOf = (state: AppState): Record<string, unknown> => omit(state, BOOKKEEPING)

export const unknownOf = (fields: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(fields).filter(([name]) => !KNOWN.has(name)))

const fieldShape = (shape: Shape, name: string): Shape =>
  (shape.kind === 'fixed' || shape.kind === 'open') && Object.hasOwn(shape.fields, name) ? shape.fields[name] : VALUE

// Of what was read, only what the file itself states: the rest are defaults, which say nothing.
const stated = (raw: unknown, read: unknown, shape: Shape): unknown => {
  if (shape.kind !== 'fixed' || !isRecord(raw) || !isRecord(read)) return read
  return Object.fromEntries(
    Object.entries(read)
      .filter(([name]) => Object.hasOwn(raw, name))
      .map(([name, value]) => [name, stated(raw[name], value, fieldShape(shape, name))]),
  )
}

export const docOf = (raw: unknown): StateDoc => {
  const source = isRecord(raw) ? raw : {}
  const holds = holdsOf(source)
  const content = omit(source, BOOKKEEPING)
  if (holds > STATE_FORMAT) return { holds, fields: content }
  const naming = Object.hasOwn(source, FORMER_FIELD) ? { ...source, watchlists: true } : source
  const known = stated(naming, knownOf(normalizeState(source)), STATE_SHAPE) as Record<string, unknown>
  return { holds, fields: { ...known, ...unknownOf(content) } }
}

// The settings in full, with the defaults in place of what the doc leaves unsaid.
export const completeFields = ({ holds, fields }: StateDoc): Record<string, unknown> => ({
  ...knownOf(normalizeState(fields)),
  ...(holds > STATE_FORMAT ? fields : unknownOf(fields)),
})

export const sameContent = (a: StateDoc, b: StateDoc): boolean =>
  Math.max(a.holds, b.holds) > STATE_FORMAT ? same(a.fields, b.fields) : same(completeFields(a), completeFields(b))

// Of the fields this doji does not know, only those that some copy from Drive held may go back there.
export const withoutStrays = (doc: StateDoc, copies: StateDoc[]): StateDoc => {
  const shared = new Set(copies.flatMap((copy) => Object.keys(unknownOf(copy.fields))))
  const strays = Object.keys(unknownOf(doc.fields)).filter((name) => !shared.has(name))
  return { holds: doc.holds, fields: omit(doc.fields, strays) }
}

export const withUnknownFrom = (doc: StateDoc, other: StateDoc): StateDoc => ({
  holds: Math.max(doc.holds, other.holds),
  fields: { ...unknownOf(other.fields), ...doc.fields },
})

export const driveFileText = (doc: StateDoc, version: string, { seen, steps, ...made }: Made): string => {
  const uploads = [...seen].map(([run, upload]) => [run, upload, steps.get(run)].filter((part) => part !== undefined).join(' '))
  const stamp = { format: STATE_FORMAT, version, holds: Math.max(STATE_FORMAT, doc.holds), ...made, seen: uploads }
  return JSON.stringify({ ...completeFields(doc), doji: stamp }, null, 2)
}

const isEmpty = (value: unknown): boolean => value === '' || (Array.isArray(value) && value.length === 0)

// Values of a field that read the same as leaving it out, besides those that are empty.
const UNSAID = new Map<string, unknown[]>([
  ['lineStyle', ['solid']],
  ['opacity', [1]],
  // That of a trend line, and that of a simple average.
  ['kind', ['trend', 'sma']],
])

const saysNothing = (name: string, value: unknown): boolean =>
  value === false || value === null || isEmpty(value) || (UNSAID.get(name)?.includes(value) ?? false)

// Whether a record says something under a name that reading it left out.
const lost = (raw: Record<string, unknown>, read: Record<string, unknown>): boolean =>
  Object.entries(raw).some(([name, value]) => !Object.hasOwn(read, name) && !saysNothing(name, value))

// Whether reading kept everything the file says. A value may only lose the spaces around it.
const kept = (raw: unknown, read: unknown, shape: Shape, complete: boolean): boolean => {
  if (shape.kind === 'map') {
    if (!isRecord(raw) || !isRecord(read)) return false
    return Object.entries(raw).every(([name, value]) =>
      Object.hasOwn(read, name) ? kept(value, read[name], shape.entry, complete) : isEmpty(value),
    )
  }
  if (Array.isArray(read)) {
    if (!Array.isArray(raw) || raw.length !== read.length) return false
    if (shape.kind === 'list' && shape.order === 'any') return same([...raw].sort(), [...read].sort())
    const entry = shape.kind === 'list' ? shape.entry : VALUE
    return raw.every((value, index) => kept(value, read[index], entry, complete))
  }
  if (isRecord(read)) {
    if (!isRecord(raw)) return false
    if (lost(raw, read)) return false
    return Object.entries(read).every(([name, value]) =>
      Object.hasOwn(raw, name) ? kept(raw[name], value, fieldShape(shape, name), complete) : !complete,
    )
  }
  if (typeof raw === 'string' && typeof read === 'string') return raw.trim() === read.trim()
  return raw === read
}

// The names a file of an old doji uses, as they are read now.
const renamed = (raw: Record<string, unknown>): Record<string, unknown> => {
  const theme = typeof raw.theme === 'string' ? FORMER_THEMES.get(raw.theme) : undefined
  const single = !Object.hasOwn(raw, 'watchlists') && Object.hasOwn(raw, FORMER_FIELD)
  return { ...raw, ...(theme ? { theme } : {}), ...(single ? { watchlists: [{ items: raw[FORMER_FIELD] }] } : {}) }
}

// The settings of a file that cannot be read in full, as after an edit by hand: what doji would write over it lacks
// them. A file stamped with this format states as well every setting, and every field of their entries that reading it
// would otherwise fill in. Newer content cannot be judged. Only the settings are looked into: no doji writes inside one
// what it cannot read, but fields it does not know may be there at the top.
export const unreadFields = (raw: unknown): string[] => {
  const holds = holdsOf(raw)
  if (holds > STATE_FORMAT || !isRecord(raw)) return []
  const stated = renamed(raw)
  const complete = holds === STATE_FORMAT
  return Object.entries(knownOf(normalizeState(raw)))
    .filter(([name, read]) =>
      Object.hasOwn(stated, name) ? !kept(stated[name], read, fieldShape(STATE_SHAPE, name), complete) : complete,
    )
    .map(([name]) => name)
}

// Whether all of a file can be read.
export const isWhole = (raw: unknown): boolean => holdsOf(raw) > STATE_FORMAT || (isRecord(raw) && unreadFields(raw).length === 0)
