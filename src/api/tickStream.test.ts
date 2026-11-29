import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { LiveTick } from '../../shared/types'
import { createLiveStream } from './tickStream'

const tick: LiveTick = { symbol: 'AAPL', price: 353.2, change: 4.1, changePercent: 1.18, time: 1795532303000, session: 'regular', volume: 100 }

const sources: FakeEventSource[] = []

class FakeEventSource {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSED = 2
  readyState = 0
  closed = false
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  private named = new Map<string, (event: { data: unknown }) => void>()

  constructor(public url: string) {
    sources.push(this)
  }

  addEventListener(name: string, listener: (event: { data: unknown }) => void) {
    this.named.set(name, listener)
  }

  close() {
    this.closed = true
    this.readyState = FakeEventSource.CLOSED
  }

  connect() {
    this.readyState = FakeEventSource.OPEN
    this.onopen?.()
  }

  send(data: unknown) {
    this.onmessage?.({ data })
  }

  sendAlerts(data: unknown) {
    this.named.get('alerts')?.({ data })
  }

  lose() {
    this.readyState = FakeEventSource.CONNECTING
    this.onerror?.()
  }

  giveUp() {
    this.readyState = FakeEventSource.CLOSED
    this.onerror?.()
  }
}

const asked = () => Promise.resolve()

const closedOnes = () => sources.map((source) => source.closed)

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('EventSource', FakeEventSource)
  sources.length = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('Should open the stream of the symbols, escaping them', async () => {
  createLiveStream().openTicks(['AAPL', 'EURUSD=X', '^GSPC'], () => undefined)
  await asked()
  expect(sources.map((source) => source.url)).toEqual(['/api/stream?symbols=AAPL,EURUSD%3DX,%5EGSPC'])
})

test('Should open one stream for all that is asked for in the same instant', async () => {
  const stream = createLiveStream()
  stream.openTicks(['KO', 'AAPL'], () => undefined)
  stream.openTicks(['^GSPC', 'AAPL'], () => undefined)
  stream.openAlerts(() => undefined)
  await asked()
  expect(sources.map((source) => source.url)).toEqual(['/api/stream?symbols=AAPL,KO,%5EGSPC&alerts=1'])
})

test('Should open a stream for the alerts alone', async () => {
  createLiveStream().openAlerts(() => undefined)
  await asked()
  expect(sources.map((source) => source.url)).toEqual(['/api/stream?alerts=1'])
})

test('Should follow at most two hundred symbols for each reader, so that a long list leaves room for the rest', async () => {
  const stream = createLiveStream()
  stream.openTicks(Array.from({ length: 230 }, (_, index) => `S${String(index).padStart(3, '0')}`), () => undefined)
  stream.openTicks(['^GSPC'], () => undefined)
  await asked()
  const symbols = new URL(sources[0].url, 'http://127.0.0.1').searchParams.get('symbols')?.split(',')
  expect(symbols).toHaveLength(201)
  expect(symbols?.slice(-2)).toEqual(['S199', '^GSPC'])
})

test('Should pass on the ticks of each message', async () => {
  const received: LiveTick[][] = []
  createLiveStream().openTicks(['AAPL', 'KO'], (ticks) => received.push(ticks))
  await asked()
  sources[0].send(JSON.stringify([tick, { ...tick, symbol: 'KO', session: 'post', volume: null }]))
  expect(received).toEqual([[tick, { ...tick, symbol: 'KO', session: 'post', volume: null }]])
})

test('Should give each reader only the ticks of its own symbols, however they are written', async () => {
  const stream = createLiveStream()
  const list: LiveTick[][] = []
  const ticker: LiveTick[][] = []
  stream.openTicks(['aapl'], (ticks) => list.push(ticks))
  stream.openTicks(['KO'], (ticks) => ticker.push(ticks))
  await asked()
  sources[0].send(JSON.stringify([tick]))
  expect(list).toEqual([[tick]])
  expect(ticker).toEqual([])
})

test('Should skip what is not a tick and say nothing when a message has none', async () => {
  const received: LiveTick[][] = []
  createLiveStream().openTicks(['AAPL'], (ticks) => received.push(ticks))
  await asked()
  sources[0].send('no es json')
  sources[0].send(JSON.stringify({ symbol: 'AAPL' }))
  sources[0].send(JSON.stringify([null, 7, { ...tick, price: 'caro' }, { ...tick, session: 'night' }, { ...tick, time: null }]))
  sources[0].send(42)
  expect(received).toEqual([])
  sources[0].send(JSON.stringify([{ ...tick, price: Number.NaN }, tick]))
  expect(received).toEqual([[tick]])
})

test('Should pass the alerts to whoever listens for them and to nobody else', async () => {
  const stream = createLiveStream()
  const ticks: LiveTick[][] = []
  const alerts: unknown[] = []
  stream.openTicks(['AAPL'], (received) => ticks.push(received))
  stream.openAlerts((data) => alerts.push(data))
  await asked()
  sources[0].sendAlerts('[{"id":"a1"}]')
  expect(alerts).toEqual(['[{"id":"a1"}]'])
  expect(ticks).toEqual([])
})

test('Should keep the stream while what is asked for stays the same', async () => {
  const stream = createLiveStream()
  const close = stream.openTicks(['AAPL', 'KO'], () => undefined)
  await asked()
  stream.openTicks(['KO'], () => undefined)
  await asked()
  close()
  stream.openTicks(['AAPL'], () => undefined)
  await asked()
  expect(closedOnes()).toEqual([false])
})

test('Should keep listening on the previous stream until the new one is open', async () => {
  const stream = createLiveStream()
  const alerts: unknown[] = []
  stream.openAlerts((data) => alerts.push(data))
  await asked()
  sources[0].connect()
  stream.openTicks(['AAPL'], () => undefined)
  await asked()
  expect(closedOnes()).toEqual([false, false])
  sources[0].sendAlerts('meanwhile')
  sources[1].connect()
  expect(closedOnes()).toEqual([true, false])
  expect(alerts).toEqual(['meanwhile'])
})

test('Should not close the newer stream when the previous one connects again', async () => {
  const stream = createLiveStream()
  stream.openAlerts(() => undefined)
  await asked()
  sources[0].connect()
  stream.openTicks(['AAPL'], () => undefined)
  await asked()
  sources[0].lose()
  sources[0].connect()
  expect(closedOnes()).toEqual([false, false])
  sources[1].connect()
  expect(closedOnes()).toEqual([true, false])
})

test('Should drop a stream that never opened before opening another', async () => {
  const stream = createLiveStream()
  stream.openAlerts(() => undefined)
  await asked()
  sources[0].connect()
  stream.openTicks(['AAPL'], () => undefined)
  await asked()
  stream.openTicks(['KO'], () => undefined)
  await asked()
  expect(closedOnes()).toEqual([false, true, false])
  sources[2].connect()
  expect(closedOnes()).toEqual([true, true, false])
})

test('Should close the stream when asked', async () => {
  const close = createLiveStream().openTicks(['AAPL'], () => undefined)
  await asked()
  close()
  await asked()
  expect(closedOnes()).toEqual([true])
})

test('Should close every stream once nobody listens', async () => {
  const stream = createLiveStream()
  const closeAlerts = stream.openAlerts(() => undefined)
  await asked()
  sources[0].connect()
  const closeTicks = stream.openTicks(['AAPL'], () => undefined)
  await asked()
  closeAlerts()
  closeTicks()
  await asked()
  expect(closedOnes()).toEqual([true, true])
})

test('Should leave the reconnection to the browser while it keeps trying', async () => {
  createLiveStream().openTicks(['AAPL'], () => undefined)
  await asked()
  sources[0].lose()
  vi.advanceTimersByTime(120_000)
  expect(closedOnes()).toEqual([false])
})

test('Should open the stream again half a minute after the browser gave up', async () => {
  const received: LiveTick[][] = []
  createLiveStream().openTicks(['AAPL'], (ticks) => received.push(ticks))
  await asked()
  sources[0].giveUp()
  vi.advanceTimersByTime(29_999)
  expect(sources).toHaveLength(1)
  vi.advanceTimersByTime(1)
  expect(sources).toHaveLength(2)
  sources[1].send(JSON.stringify([tick]))
  expect(received).toEqual([[tick]])
})

test('Should keep the previous stream and try again later when the new one is refused', async () => {
  const stream = createLiveStream()
  stream.openAlerts(() => undefined)
  await asked()
  sources[0].connect()
  stream.openTicks(['AAPL'], () => undefined)
  await asked()
  sources[1].giveUp()
  expect(sources[0].closed).toBe(false)
  vi.advanceTimersByTime(30_000)
  expect(sources.map((source) => source.url).at(-1)).toBe('/api/stream?symbols=AAPL&alerts=1')
  expect(sources).toHaveLength(3)
})

test('Should try again once, with what is asked for now, when the previous stream fails too', async () => {
  const stream = createLiveStream()
  stream.openAlerts(() => undefined)
  await asked()
  sources[0].connect()
  stream.openTicks(['AAPL'], () => undefined)
  await asked()
  sources[1].giveUp()
  sources[0].giveUp()
  vi.advanceTimersByTime(120_000)
  expect(sources.map((source) => source.url).slice(2)).toEqual(['/api/stream?symbols=AAPL&alerts=1'])
})

test('Should not try again for a previous stream the browser gave up on while the new one connects', async () => {
  const stream = createLiveStream()
  stream.openAlerts(() => undefined)
  await asked()
  sources[0].connect()
  stream.openTicks(['AAPL'], () => undefined)
  await asked()
  sources[0].giveUp()
  vi.advanceTimersByTime(60_000)
  expect(closedOnes()).toEqual([true, false])
})

test('Should open at once what is asked for while it waits to try again', async () => {
  const stream = createLiveStream()
  stream.openTicks(['AAPL'], () => undefined)
  await asked()
  sources[0].giveUp()
  stream.openTicks(['KO'], () => undefined)
  await asked()
  expect(sources).toHaveLength(2)
  vi.advanceTimersByTime(60_000)
  expect(sources).toHaveLength(2)
})

test('Should not open the stream again once it was closed on purpose', async () => {
  const close = createLiveStream().openTicks(['AAPL'], () => undefined)
  await asked()
  sources[0].giveUp()
  close()
  await asked()
  vi.advanceTimersByTime(60_000)
  expect(sources).toHaveLength(1)
})

test('Should do nothing where the browser has no event streams', async () => {
  vi.stubGlobal('EventSource', undefined)
  const stream = createLiveStream()
  const close = stream.openTicks(['AAPL'], () => undefined)
  const closeAlerts = stream.openAlerts(() => undefined)
  await asked()
  expect(() => {
    close()
    closeAlerts()
  }).not.toThrow()
  expect(sources).toEqual([])
})
