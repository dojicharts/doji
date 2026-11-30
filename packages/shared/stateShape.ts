// The fields of the alert of an entry, and those that say what the alert watches.
export type AlertShape = { fields: string[]; place: string[] }

// How the parts of the saved state are told apart, read back and merged.
export type Shape =
  | { kind: 'value' }
  // A group of settings: what one side leaves out says nothing.
  | { kind: 'fixed'; fields: Record<string, Shape> }
  // An entry of a list: what one side leaves out was removed there. The fields of a group change as one.
  | { kind: 'open'; fields: Record<string, Shape>; together: string[][]; alert?: AlertShape }
  // Entries by name, of which one missing is one removed.
  | { kind: 'map'; entry: Shape }
  // Entries told apart by their key, in an order the person gives them, in no order, or newest first.
  | { kind: 'list'; keyOf: (entry: unknown) => string; entry: Shape; order: 'own' | 'any' | 'newest' }

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export const VALUE: Shape = { kind: 'value' }

const textIn = (entry: unknown, field: string): string | null => {
  const text = isRecord(entry) ? entry[field] : null
  return typeof text === 'string' ? text : null
}

const byItself = (entry: unknown): string => JSON.stringify(entry)

const byId = (entry: unknown): string => textIn(entry, 'id') ?? byItself(entry)

const bySymbol = (entry: unknown): string => textIn(entry, 'symbol')?.toUpperCase() ?? byItself(entry)

// No symbol holds a space, so a section is never taken for one.
const byItem = (entry: unknown): string => (textIn(entry, 'kind') === 'section' ? `section ${byId(entry)}` : bySymbol(entry))

const fixed = (fields: Record<string, Shape> = {}): Shape => ({ kind: 'fixed', fields })

const open = (fields: Record<string, Shape> = {}, together: string[][] = [], alert?: AlertShape): Shape => ({
  kind: 'open',
  fields,
  together,
  alert,
})

const map = (entry: Shape): Shape => ({ kind: 'map', entry })

const list = (keyOf: (entry: unknown) => string, entry: Shape, order: 'own' | 'any' | 'newest' = 'own'): Shape => ({
  kind: 'list',
  keyOf,
  entry,
  order,
})

// Where a drawing is and its alert: half of one change and half of another would be neither.
const GEOMETRY = ['kind', 'pane', 'timeframe', 'pricedAt', 'p1', 'p2', 'value', 'offset', 'stop', 'target', 'top', 'bottom', 'date', 'from', 'side', 'extendRight', 'currency']
const ALERT = ['alert', 'alertRepeat', 'alertUntil', 'alertFiredOn']

export const STATE_SHAPE: Shape = fixed({
  watchlists: list(byId, open({ items: list(byItem, open()) })),
  lines: map(list(byId, open({}, [GEOMETRY, ALERT], { fields: ALERT, place: GEOMETRY }))),
  notes: map(VALUE),
  flags: map(VALUE),
  holdings: map(VALUE),
  indicatorAlerts: map(list(byId, open())),
  lineLooks: map(VALUE),
  indicators: fixed({
    volume: fixed(),
    volumeMa: fixed(),
    rsi: fixed(),
    sma: list(byId, open()),
    bollinger: fixed(),
    macd: fixed(),
    volumeProfile: fixed(),
    levels: fixed(),
    marks: fixed(),
    patterns: fixed({ kinds: list(byItself, VALUE, 'any') }),
    gaps: fixed(),
    divergences: fixed(),
  }),
  chart: fixed(),
  ticker: fixed({ items: list(bySymbol, open()) }),
  watchlistColumns: list(byItself, VALUE, 'any'),
  filters: list(byId, open()),
  alertHistory: list(byId, VALUE, 'newest'),
})
