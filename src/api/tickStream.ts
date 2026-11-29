import type { LiveTick, TickSession } from '../../shared/types'

export type OpenTickStream = (symbols: string[], onTicks: (ticks: LiveTick[]) => void) => () => void

export type OpenAlertMessages = (onData: (data: unknown) => void) => () => void

type TickReader = { symbols: string[]; onTicks: (ticks: LiveTick[]) => void }

const REOPEN_MS = 30_000
const MAX_READER_SYMBOLS = 200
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

const readTicks = (data: unknown): LiveTick[] => {
  try {
    const parsed: unknown = typeof data === 'string' ? JSON.parse(data) : null
    return Array.isArray(parsed) ? parsed.filter(isTick) : []
  } catch {
    return []
  }
}

const urlFor = (readers: TickReader[], withAlerts: boolean): string | null => {
  const symbols = [...new Set(readers.flatMap((reader) => reader.symbols.slice(0, MAX_READER_SYMBOLS)))].sort()
  const query = [
    ...(symbols.length > 0 ? [`symbols=${symbols.map(encodeURIComponent).join(',')}`] : []),
    ...(withAlerts ? ['alerts=1'] : []),
  ]
  return query.length > 0 ? `/api/stream?${query.join('&')}` : null
}

export const createLiveStream = (): { openTicks: OpenTickStream; openAlerts: OpenAlertMessages } => {
  const tickReaders = new Set<TickReader>()
  const alertReaders = new Set<(data: unknown) => void>()
  let sources: EventSource[] = []
  let url: string | null = null
  let reopen: ReturnType<typeof setTimeout> | null = null
  let planned = false

  const close = (closing: EventSource[]): void => {
    sources = sources.filter((source) => !closing.includes(source))
    closing.forEach((source) => source.close())
  }

  const stopWaiting = (): void => {
    if (reopen !== null) clearTimeout(reopen)
    reopen = null
  }

  const deliver = (data: unknown): void => {
    const ticks = readTicks(data)
    tickReaders.forEach((reader) => {
      const wanted = new Set(reader.symbols.map((symbol) => symbol.toUpperCase()))
      const own = ticks.filter((tick) => wanted.has(tick.symbol.toUpperCase()))
      if (own.length > 0) reader.onTicks(own)
    })
  }

  const open = (): void => {
    if (url === null) return
    close(sources.filter((source) => source.readyState !== EventSource.OPEN))
    const current = new EventSource(url)
    sources = [...sources, current]
    current.onopen = () => close(sources.slice(0, Math.max(sources.indexOf(current), 0)))
    current.onmessage = (event) => deliver(event.data)
    current.addEventListener('alerts', (event) => alertReaders.forEach((reader) => reader((event as MessageEvent).data)))
    current.onerror = () => {
      if (!sources.includes(current) || current.readyState !== EventSource.CLOSED) return
      const newest = sources.at(-1) === current
      close([current])
      if (newest) openLater()
    }
  }

  const openLater = (): void => {
    if (reopen !== null) return
    reopen = setTimeout(() => {
      reopen = null
      open()
    }, REOPEN_MS)
  }

  const sync = (): void => {
    planned = false
    const wanted = urlFor([...tickReaders], alertReaders.size > 0)
    if (wanted === url) return
    url = wanted
    stopWaiting()
    if (wanted === null) close(sources)
    else open()
  }

  const plan = (): void => {
    if (planned) return
    planned = true
    queueMicrotask(sync)
  }

  const join = <Reader>(readers: Set<Reader>, reader: Reader): (() => void) => {
    if (typeof EventSource === 'undefined') return () => undefined
    readers.add(reader)
    plan()
    return () => {
      readers.delete(reader)
      plan()
    }
  }

  return {
    openTicks: (symbols, onTicks) => join(tickReaders, { symbols, onTicks }),
    openAlerts: (onData) => join(alertReaders, (data: unknown) => onData(data)),
  }
}

const shared = createLiveStream()

export const openTickStream: OpenTickStream = shared.openTicks

export const openAlertMessages: OpenAlertMessages = shared.openAlerts
