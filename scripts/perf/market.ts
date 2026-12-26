// A simulated Yahoo for the performance measurements: 100 symbols, their histories, quotes, logos and live prices,
// all made from a seed and with no network. No Node here: the measuring build of the desktop app runs it in its window.

const DAY = 86_400
const FULL_BARS = 11_000
const SESSION_OPEN = 14.5 * 3600
const SESSION_MINUTE = 1800
const LOGO_SIDE = 500
const TICK_STEP_MS = 50
const ACTIVE_EVERY = 5

export const PERF_SYMBOLS = Array.from({ length: 100 }, (_, i) => `P${String(i + 1).padStart(3, '0')}`)

export const PERF_ACTIVE = PERF_SYMBOLS[0]

export const nameOf = (symbol: string): string => `Perf Company ${symbol}`

export type MarketAnswer = { status: number; type: string; body: string | Uint8Array<ArrayBuffer> }

export type Count = { requests: number; bytes: number }

export type Series = { time: number[]; open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] }

// Which symbols get the live prices: with the active one among them, one tick in five is for it.
export type TickMode = 'with-active' | 'without-active'

const indexOf = (symbol: string): number => Number(symbol.replace(/\D/g, '')) || 1

export const barsFor = (symbol: string): number => (indexOf(symbol) % 4 === 1 ? FULL_BARS : 3000 + (indexOf(symbol) % 7) * 500)

const randomFrom = (seed: number): (() => number) => {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

const isWeekend = (seconds: number): boolean => [0, 6].includes(new Date(seconds * 1000).getUTCDay())

// The sessions up to the last one that has started, oldest first, each at the hour New York opens in UTC.
const sessionsUntil = (now: number, count: number): number[] => {
  let day = Math.floor((now - SESSION_OPEN) / DAY) * DAY
  const days: number[] = []
  while (days.length < count) {
    if (!isWeekend(day)) days.push(day + SESSION_OPEN)
    day -= DAY
  }
  return days.reverse()
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

const crc32 = (bytes: Uint8Array): number => {
  let c = 0xffffffff
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const adler32 = (bytes: Uint8Array): number => {
  let a = 1
  let b = 0
  for (const byte of bytes) {
    a = (a + byte) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}

const uint32 = (value: number): number[] => [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]

const chunk = (type: string, data: number[]): number[] => {
  const body = [...type].map((letter) => letter.charCodeAt(0)).concat(data)
  return [...uint32(data.length), ...body, ...uint32(crc32(Uint8Array.from(body)))]
}

// A square of one colour, with one bit a pixel and its data stored as it is: about 32 KB, with nothing to compress with.
export const logoPng = (symbol: string): Uint8Array<ArrayBuffer> => {
  const random = randomFrom(indexOf(symbol))
  const colour = [random() * 256, random() * 256, random() * 256].map(Math.floor)
  const pixels = new Uint8Array(LOGO_SIDE * (1 + Math.ceil(LOGO_SIDE / 8)))
  const length = pixels.length
  const stored = [0x78, 0x01, 0x01, length & 255, length >>> 8, ~length & 255, (~length >>> 8) & 255]
  const data = stored.concat([...pixels], uint32(adler32(pixels)))
  return Uint8Array.from([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...chunk('IHDR', [...uint32(LOGO_SIDE), ...uint32(LOGO_SIDE), 1, 3, 0, 0, 0]),
    ...chunk('PLTE', colour),
    ...chunk('IDAT', data),
    ...chunk('IEND', []),
  ])
}

const varint = (value: bigint): number[] => {
  const out: number[] = []
  let rest = value
  do {
    let byte = Number(rest & 127n)
    rest >>= 7n
    if (rest) byte |= 128
    out.push(byte)
  } while (rest)
  return out
}

const zigzag = (value: number): number[] => varint(BigInt(Math.round(value)) << 1n)

const float32 = (value: number): number[] => {
  const view = new DataView(new ArrayBuffer(4))
  view.setFloat32(0, value, true)
  return [...new Uint8Array(view.buffer)]
}

export type Tick = { symbol: string; price: number; time: number; change: number; changePercent: number; volume: number }

// The protobuf message of Yahoo's stream, with the fields core/provider/pricing.ts reads.
export const encodeTick = ({ symbol, price, time, change, changePercent, volume }: Tick): string => {
  const name = [...symbol].map((letter) => letter.charCodeAt(0))
  const bytes = [
    ...[0x0a, name.length, ...name],
    ...[0x15, ...float32(price)],
    ...[0x18, ...zigzag(time)],
    ...[0x38, 1],
    ...[0x45, ...float32(changePercent)],
    ...[0x48, ...zigzag(volume)],
    ...[0x65, ...float32(change)],
  ]
  return btoa(String.fromCharCode(...bytes))
}

export type Market = ReturnType<typeof createMarket>

export const createMarket = ({ now = () => Date.now(), seed = 42 }: { now?: () => number; seed?: number } = {}) => {
  const sessions = sessionsUntil(Math.floor(now() / 1000), FULL_BARS)
  const lastSession = sessions[sessions.length - 1]
  const kept = new Map<string, Series>()
  const live = new Map<string, { price: number; time: number; volume: number }>()
  const counts: Record<string, Count> = {}
  const asked = new Map<string, number>()

  const seriesOf = (symbol: string): Series => {
    const known = kept.get(symbol)
    if (known) return known
    const random = randomFrom(seed + indexOf(symbol) * 7919)
    const time = sessions.slice(-barsFor(symbol))
    const series: Series = { time, open: [], high: [], low: [], close: [], volume: [] }
    let price = 20 + random() * 80
    for (let i = 0; i < time.length; i += 1) {
      const open = price * (1 + (random() - 0.5) * 0.01)
      price = Math.max(open * (1 + (random() - 0.495) * 0.03), 1)
      series.open.push(open)
      series.close.push(price)
      series.high.push(Math.max(open, price) * (1 + random() * 0.01))
      series.low.push(Math.min(open, price) * (1 - random() * 0.01))
      series.volume.push(Math.round(1e6 + random() * 5e7))
    }
    kept.set(symbol, series)
    return series
  }

  const liveOf = (symbol: string) => {
    const series = seriesOf(symbol)
    const state = live.get(symbol) ?? { price: series.close.at(-1)!, time: lastSession + SESSION_MINUTE, volume: series.volume.at(-1)! }
    live.set(symbol, state)
    return state
  }

  const previousClose = (symbol: string): number => seriesOf(symbol).close.at(-2)!

  const metaOf = (symbol: string) => {
    const state = liveOf(symbol)
    return {
      currency: 'USD',
      symbol,
      exchangeName: 'NMS',
      fullExchangeName: 'NasdaqGS',
      regularMarketTime: Math.floor(state.time),
      hasPrePostMarketData: false,
      exchangeTimezoneName: 'America/New_York',
      regularMarketPrice: state.price,
      longName: nameOf(symbol),
      chartPreviousClose: previousClose(symbol),
      regularMarketVolume: state.volume,
    }
  }

  const chartOf = (symbol: string, from: number) => {
    const series = seriesOf(symbol)
    const state = liveOf(symbol)
    const found = series.time.findIndex((time) => time >= from)
    const at = found < 0 ? series.time.length - 1 : found
    const [open, high, low, close, volume] = [series.open, series.high, series.low, series.close, series.volume].map((list) => list.slice(at))
    const last = close.length - 1
    close[last] = state.price
    high[last] = Math.max(high[last], state.price)
    low[last] = Math.min(low[last], state.price)
    volume[last] = state.volume
    const timestamp = series.time.slice(at)
    const dividends = Object.fromEntries(
      series.time.filter((time, i) => i % 63 === 5 && time >= timestamp[0]).map((time) => [time, { date: time, amount: 0.25 }]),
    )
    return { chart: { result: [{ meta: metaOf(symbol), timestamp, events: { dividends }, indicators: { quote: [{ open, high, low, close, volume }] } }] } }
  }

  const json = (value: unknown): MarketAnswer => ({ status: 200, type: 'application/json', body: JSON.stringify(value) })

  const route = (url: URL): [string, MarketAnswer] => {
    const last = decodeURIComponent(url.pathname.split('/').at(-1) ?? '')
    if (url.pathname.startsWith('/v8/finance/chart/')) {
      const from = Number(url.searchParams.get('period1'))
      return [from > 0 ? 'chart-tail' : 'chart-full', json(chartOf(last, from))]
    }
    if (url.pathname.includes('/spark')) {
      const symbols = (url.searchParams.get('symbols') ?? '').split(',')
      return ['quotes', json({ spark: { result: symbols.map((symbol) => ({ symbol, response: [{ meta: metaOf(symbol) }] })) } })]
    }
    if (url.pathname.includes('/quoteSummary/')) {
      const next = { earningsDate: [{ raw: lastSession + 40 * DAY }], isEarningsDateEstimate: true }
      return ['summary', json({ quoteSummary: { result: [{ calendarEvents: { earnings: next }, earnings: { earningsChart: { quarterly: [] } } }] } })]
    }
    if (url.hostname === 'static2.finnhub.io') return ['logo', { status: 200, type: 'image/png', body: logoPng(last.replace('.png', '')) }]
    // The word Yahoo asks for before it answers about a company, and the page that gives its cookie.
    if (url.pathname.endsWith('/getcrumb')) return ['session', { status: 200, type: 'text/plain', body: 'perfcrumb' }]
    return ['other', { status: 404, type: 'application/json', body: '{}' }]
  }

  const answer = (address: string): MarketAnswer => {
    const [kind, answered] = route(new URL(address))
    const count = (counts[kind] ??= { requests: 0, bytes: 0 })
    count.requests += 1
    count.bytes += answered.body.length
    // The time of the request does not make it a different one.
    const same = address.replace(/([?&](period2|crumb)=)[^&]*/g, '$1*')
    asked.set(same, (asked.get(same) ?? 0) + 1)
    return answered
  }

  let perSecond = 0
  let mode: TickMode = 'with-active'
  let sent = 0

  // Yahoo's live stream: the prices of what is subscribed, at the rate that setTicks gave.
  const openStream = (send: (message: string) => void) => {
    const random = randomFrom(seed)
    let subscribed: string[] = []
    let debt = 0
    let count = 0
    const tick = (symbol: string): void => {
      const state = liveOf(symbol)
      state.price = Math.max(Math.round(state.price * (1 + (random() - 0.5) * 0.002) * 100) / 100, 1)
      state.time += 0.05
      state.volume += 100
      const previous = previousClose(symbol)
      const message = encodeTick({
        symbol,
        price: state.price,
        time: state.time * 1000,
        change: state.price - previous,
        changePercent: (state.price / previous - 1) * 100,
        volume: state.volume,
      })
      sent += 1
      send(JSON.stringify({ message }))
    }
    const timer = setInterval(() => {
      const others = subscribed.filter((symbol) => symbol !== PERF_ACTIVE)
      if (others.length === 0) return
      debt += (perSecond * TICK_STEP_MS) / 1000
      for (; debt >= 1; debt -= 1) {
        count += 1
        const active = mode === 'with-active' && count % ACTIVE_EVERY === 0 && subscribed.includes(PERF_ACTIVE)
        tick(active ? PERF_ACTIVE : others[Math.floor(random() * others.length)])
      }
    }, TICK_STEP_MS)
    return {
      receive: (data: string): void => {
        const { subscribe } = JSON.parse(data) as { subscribe?: string[] }
        if (subscribe) subscribed = subscribe
      },
      close: (): void => clearInterval(timer),
    }
  }

  return {
    answer,
    openStream,
    series: seriesOf,
    setTicks: (rate: number, next: TickMode = 'with-active'): void => {
      perSecond = rate
      mode = next
    },
    stats: () => ({
      provider: structuredClone(counts),
      repeated: [...asked].filter(([, times]) => times > 1).sort((a, b) => b[1] - a[1]).slice(0, 20),
      ticks: sent,
    }),
  }
}
