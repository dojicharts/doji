import { MAX_FILTERS, MAX_LISTS, MAX_SMAS } from './limits'
import { STATE_FORMAT, type StateDoc, docOf, omit, same } from './stateDoc'
import { type AlertShape, STATE_SHAPE, type Shape, VALUE, isRecord } from './stateShape'
import { MAX_TICKER_ITEMS } from './ticker'

// The side whose change counts when both changed the same thing.
export type Prefer = 'mine' | 'theirs'

// `reading` says that the base is what this doji reads of theirs. What theirs holds beyond it is then never news, and
// whatever mine lacks of the base was removed.
type Rules = { prefer: Prefer; reading: boolean }

type Entries = Map<string, unknown>

type ListShape = Extract<Shape, { kind: 'list' }>

type RecordShape = Extract<Shape, { kind: 'fixed' | 'open' }>

// Two computers that watch the same price record the same crossing moments apart.
const SAME_CROSSING_MS = 2 * 60_000

const asRecord = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})

const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const namesOf = (a: Record<string, unknown>, b: Record<string, unknown>): string[] => [
  ...new Set([...Object.keys(a), ...Object.keys(b)]),
]

const present = (entries: [string, unknown][]): Record<string, unknown> =>
  Object.fromEntries(entries.filter(([, value]) => value !== undefined))

// A name can come from the file, and every object answers to some it was never given, such as "constructor".
const at = (record: Record<string, unknown>, name: string): unknown => (Object.hasOwn(record, name) ? record[name] : undefined)

const pick = (record: Record<string, unknown>, names: string[]): Record<string, unknown> =>
  present(names.map((name) => [name, at(record, name)]))

const chosen = (rules: Rules, base: unknown, mine: unknown, theirs: unknown): unknown => {
  if (same(mine, theirs) || same(theirs, base)) return mine
  if (same(mine, base)) return theirs
  return rules.prefer === 'mine' ? mine : theirs
}

const merged = (rules: Rules, shape: Shape, base: unknown, mine: unknown, theirs: unknown): unknown => {
  if ((shape.kind === 'fixed' || shape.kind === 'open') && isRecord(mine) && isRecord(theirs)) {
    return mergedRecord(rules, shape, asRecord(base), mine, theirs)
  }
  if (shape.kind === 'map' && isRecord(mine) && isRecord(theirs)) return mergedMap(rules, shape.entry, asRecord(base), mine, theirs)
  if (shape.kind === 'list' && Array.isArray(mine) && Array.isArray(theirs)) {
    return mergedList(rules, shape, asList(base), mine, theirs)
  }
  return chosen(rules, base, mine, theirs)
}

// An alert that fired on one side, or was turned off there, says nothing about where the other side moved it, nor about
// what that side set since: it stays on, an alert too many being better than one lost.
const mergedAlert = (
  { fields, place }: AlertShape,
  merged: Record<string, unknown>,
  base: Record<string, unknown>,
  mine: Record<string, unknown>,
  theirs: Record<string, unknown>,
): Record<string, unknown> => {
  const armed = (side: Record<string, unknown>): boolean => at(side, 'alert') === true
  const settings = (side: Record<string, unknown>) => pick(side, fields.filter((name) => name !== 'alertFiredOn'))
  // Turned off there, or changed in nothing but the day it last fired.
  const spent = (side: Record<string, unknown>): boolean => !armed(side) || same(settings(side), settings(base))
  for (const [own, other] of [[mine, theirs], [theirs, mine]]) {
    if (!armed(own) || !spent(other) || same(pick(own, fields), pick(other, fields))) continue
    const moved = same(pick(merged, place), pick(own, place)) && !same(pick(own, place), pick(other, place))
    if (moved || (!spent(own) && !armed(other))) return pick(own, fields)
  }
  return pick(merged, fields)
}

const mergedRecord = (
  rules: Rules,
  shape: RecordShape,
  base: Record<string, unknown>,
  mine: Record<string, unknown>,
  theirs: Record<string, unknown>,
): Record<string, unknown> => {
  const field = (name: string): Shape => (at(shape.fields, name) as Shape | undefined) ?? VALUE
  const groups = shape.kind === 'open' ? shape.together : []
  const grouped = new Set(groups.flat())
  const single = namesOf(mine, theirs)
    .filter((name) => !grouped.has(name))
    .map((name): [string, unknown] => {
      const [own, other] = [at(mine, name), at(theirs, name)]
      if (shape.kind === 'fixed' && (own === undefined || other === undefined)) return [name, own === undefined ? other : own]
      return [name, merged(rules, field(name), at(base, name), own, other)]
    })
  const together = groups.map(
    (group) => chosen(rules, pick(base, group), pick(mine, group), pick(theirs, group)) as Record<string, unknown>,
  )
  const fields = Object.assign(present(single), ...together) as Record<string, unknown>
  // Reading, what the save did to an alert stands: what the file holds beyond the base is not news.
  const alert = shape.kind === 'open' && !rules.reading ? shape.alert : undefined
  return alert ? { ...omit(fields, alert.fields), ...mergedAlert(alert, fields, base, mine, theirs) } : fields
}

// One entry of a list or a map. Removed on one side and left alone on the other, it goes; removed on one side and
// changed on the other, it stays, since that loses nothing.
const mergedEntry = (rules: Rules, shape: Shape, base: unknown, mine: unknown, theirs: unknown): unknown => {
  if (mine !== undefined && theirs !== undefined) return merged(rules, shape, base, mine, theirs)
  const left = mine === undefined ? theirs : mine
  if (base === undefined) return left
  if (rules.reading && mine === undefined) return undefined
  return same(left, base) ? undefined : left
}

const mergedMap = (
  rules: Rules,
  shape: Shape,
  base: Record<string, unknown>,
  mine: Record<string, unknown>,
  theirs: Record<string, unknown>,
): Record<string, unknown> =>
  present(
    namesOf(mine, theirs).map((name): [string, unknown] => {
      if (shape.kind !== 'list') return [name, mergedEntry(rules, shape, at(base, name), at(mine, name), at(theirs, name))]
      // A name with no list holds an empty one, so that each entry is merged on its own.
      const list = merged(rules, shape, at(base, name) ?? [], at(mine, name) ?? [], at(theirs, name) ?? [])
      return [name, Array.isArray(list) && list.length === 0 ? undefined : list]
    }),
  )

// A key used twice is told apart by its turn, so that no entry is lost.
const keyed = (list: unknown[], keyOf: (entry: unknown) => string): Entries => {
  const entries: Entries = new Map()
  const turns = new Map<string, number>()
  for (const entry of list) {
    const key = keyOf(entry)
    const turn = turns.get(key) ?? 0
    turns.set(key, turn + 1)
    entries.set(turn === 0 ? key : `${key}\n${turn}`, entry)
  }
  return entries
}

const momentOf = (event: unknown): number => Date.parse(String(asRecord(event).at)) || 0

const sameCrossing = (a: unknown, b: unknown): boolean => {
  const [one, other] = [asRecord(a), asRecord(b)]
  const alike = ['symbol', 'direction', 'text', 'label'].every((name) => one[name] === other[name])
  // The level of a labelled alert follows an indicator, which each computer works out as the price moves.
  const level = one.label !== undefined || one.level === other.level
  return alike && level && Math.abs(momentOf(a) - momentOf(b)) <= SAME_CROSSING_MS
}

// The keys of the events of mine that theirs recorded too, both since the base.
const recordedTwice = (base: Entries, mine: Entries, theirs: Entries): Set<string> => {
  const newOn = (side: Entries, other: Entries) => [...side].filter(([key]) => !base.has(key) && !other.has(key))
  const unmatched = newOn(mine, theirs)
  const twice = new Set<string>()
  for (const [, event] of newOn(theirs, mine)) {
    const match = unmatched.find(([key, own]) => !twice.has(key) && sameCrossing(own, event))
    if (match) twice.add(match[0])
  }
  return twice
}

const reordered = (base: Entries, side: Entries): boolean =>
  !same(
    [...side.keys()].filter((key) => base.has(key)),
    [...base.keys()].filter((key) => side.has(key)),
  )

// The order of the side that changed it. What only the other side has goes after what comes before it there.
const arranged = (rules: Rules, base: Entries, mine: Entries, theirs: Entries, kept: Entries): string[] => {
  const moved = { mine: reordered(base, mine), theirs: reordered(base, theirs) }
  const leads: Prefer = moved.mine && moved.theirs ? rules.prefer : moved.mine ? 'mine' : 'theirs'
  const [leader, follower] = leads === 'mine' ? [mine, theirs] : [theirs, mine]
  const order = [...leader.keys()].filter((key) => kept.has(key))
  const others = [...follower.keys()]
  others.forEach((key, index) => {
    if (!kept.has(key) || order.includes(key)) return
    const before = others.slice(0, index).findLast((other) => order.includes(other))
    order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, key)
  })
  return order
}

const mergedList = (rules: Rules, shape: ListShape, base: unknown[], mine: unknown[], theirs: unknown[]): unknown[] => {
  const [was, own, other] = [base, mine, theirs].map((list) => keyed(list, shape.keyOf))
  const twice = shape.order === 'newest' && !rules.reading ? recordedTwice(was, own, other) : new Set<string>()
  const kept: Entries = new Map()
  for (const key of new Set([...own.keys(), ...other.keys()])) {
    const entry = twice.has(key) ? undefined : mergedEntry(rules, shape.entry, was.get(key), own.get(key), other.get(key))
    if (entry !== undefined) kept.set(key, entry)
  }
  const list = arranged(rules, was, own, other, kept).map((key) => kept.get(key))
  return shape.order === 'newest' ? list.sort((a, b) => momentOf(b) - momentOf(a)) : list
}

const within = (value: unknown, most: number): boolean => asList(value).length <= most

// Reading a state over a limit would cut it.
const fits = (fields: Record<string, unknown>): boolean => {
  const { watchlists, filters } = fields
  const none = Array.isArray(watchlists) && watchlists.length === 0
  return (
    !none &&
    within(watchlists, MAX_LISTS) &&
    within(filters, MAX_FILTERS) &&
    within(asRecord(fields.indicators).sma, MAX_SMAS) &&
    within(asRecord(fields.ticker).items, MAX_TICKER_ITEMS)
  )
}

// The changes both sides made since the base, field by field. Null when they cannot stand together: more entries than
// doji keeps, or no watchlist left.
export const mergeDocs = (base: StateDoc, mine: StateDoc, theirs: StateDoc, prefer: Prefer): StateDoc | null => {
  const holds = Math.max(base.holds, mine.holds, theirs.holds)
  const rules = { prefer, reading: false }
  const fields = asRecord(merged(rules, STATE_SHAPE, base.fields, mine.fields, theirs.fields))
  if (holds > STATE_FORMAT) return { holds, fields }
  return fits(fields) ? docOf({ ...fields, doji: { holds } }) : null
}

// A save of this doji written over a file with newer content, of which it changes only what it can read.
export const mergeOver = (
  file: Record<string, unknown>,
  reading: Record<string, unknown>,
  save: Record<string, unknown>,
): Record<string, unknown> => asRecord(merged({ prefer: 'mine', reading: true }, STATE_SHAPE, reading, save, file))
