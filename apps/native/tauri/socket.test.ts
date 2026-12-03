import { expect, test } from 'vitest'
import { createYahooStream } from '../../../packages/core/provider/yahooStream'
import { type PluginSocket, createTauriSocket } from './socket'

type Listener = (message: { type: string; data?: unknown } | string) => void

const fakeSocket = () => {
  const sent: string[] = []
  const state = { listener: null as Listener | null, disconnected: 0, sendFails: false }
  const socket: PluginSocket = {
    addListener: (listener) => {
      state.listener = listener
    },
    send: async (data) => {
      if (state.sendFails) throw new Error('lost')
      sent.push(data)
    },
    disconnect: async () => {
      state.disconnected += 1
    },
  }
  return { socket, sent, state }
}

const connecting = () => {
  const plugin = fakeSocket()
  let done: (socket: PluginSocket) => void = () => undefined
  let fail: (error: unknown) => void = () => undefined
  const connect = () =>
    new Promise<PluginSocket>((resolve, reject) => {
      done = resolve
      fail = reject
    })
  return { ...plugin, connect, connected: () => done(plugin.socket), failed: () => fail(new Error('refused')) }
}

const tick = () => new Promise((wake) => setTimeout(wake, 0))

const listening = (open: ReturnType<typeof createTauriSocket>) => {
  const socket = open('wss://example.com')
  const heard: string[] = []
  for (const type of ['open', 'message', 'close', 'error'] as const) {
    socket.addEventListener(type, (event) => heard.push(event.data === undefined ? type : `${type}:${String(event.data)}`))
  }
  return { socket, heard }
}

test('Should tell it is open once connected', async () => {
  const plugin = connecting()
  const { heard } = listening(createTauriSocket(plugin.connect))
  expect(heard).toEqual([])
  plugin.connected()
  await tick()
  expect(heard).toEqual(['open'])
})

test('Should pass on text messages', async () => {
  const plugin = connecting()
  const { heard } = listening(createTauriSocket(plugin.connect))
  plugin.connected()
  await tick()
  plugin.state.listener?.({ type: 'Text', data: 'hello' })
  plugin.state.listener?.({ type: 'Binary', data: [1] })
  plugin.state.listener?.({ type: 'Ping', data: [] })
  expect(heard).toEqual(['open', 'message:hello'])
})

test('Should tell it closed', async () => {
  const plugin = connecting()
  const { heard } = listening(createTauriSocket(plugin.connect))
  plugin.connected()
  await tick()
  plugin.state.listener?.({ type: 'Close', data: { code: 1000, reason: '' } })
  expect(heard).toEqual(['open', 'close'])
})

test('Should tell of an error when the connection fails and the plugin says so as a text', async () => {
  const plugin = connecting()
  const { heard } = listening(createTauriSocket(plugin.connect))
  plugin.connected()
  await tick()
  plugin.state.listener?.('WebSocket protocol error')
  expect(heard).toEqual(['open', 'error'])
})

test('Should tell of an error when it cannot connect', async () => {
  const plugin = connecting()
  const { heard } = listening(createTauriSocket(plugin.connect))
  plugin.failed()
  await tick()
  expect(heard).toEqual(['error'])
})

test('Should refuse to send before it is open', async () => {
  const plugin = connecting()
  const { socket } = listening(createTauriSocket(plugin.connect))
  expect(() => socket.send('hello')).toThrow('not open')
  plugin.connected()
  await tick()
  socket.send('hello')
  await tick()
  expect(plugin.sent).toEqual(['hello'])
})

test('Should tell of an error when a send fails', async () => {
  const plugin = connecting()
  const { socket, heard } = listening(createTauriSocket(plugin.connect))
  plugin.connected()
  await tick()
  plugin.state.sendFails = true
  socket.send('hello')
  await tick()
  expect(heard).toEqual(['open', 'error'])
})

test('Should disconnect a socket closed before it connected, and tell nothing', async () => {
  const plugin = connecting()
  const { socket, heard } = listening(createTauriSocket(plugin.connect))
  socket.close()
  plugin.connected()
  await tick()
  expect(plugin.state.disconnected).toBe(1)
  expect(plugin.state.listener).toBeNull()
  expect(heard).toEqual([])
})

test('Should tell nothing after it was closed, and disconnect once', async () => {
  const plugin = connecting()
  const { socket, heard } = listening(createTauriSocket(plugin.connect))
  plugin.connected()
  await tick()
  socket.close()
  plugin.state.listener?.({ type: 'Text', data: 'late' })
  plugin.state.listener?.({ type: 'Close', data: null })
  expect(plugin.state.disconnected).toBe(1)
  expect(heard).toEqual(['open'])
})

test('Should let the Yahoo stream subscribe once the socket opens', async () => {
  const plugin = connecting()
  const stream = createYahooStream({
    connect: createTauriSocket(plugin.connect),
    onTick: () => undefined,
    onError: () => undefined,
    setTimer: () => 0,
    clearTimer: () => undefined,
  })
  stream.setSymbols(['AAPL', 'btc-usd'])
  expect(plugin.sent).toEqual([])
  plugin.connected()
  await tick()
  expect(plugin.sent).toEqual([JSON.stringify({ subscribe: ['AAPL', 'BTC-USD'] })])
})
