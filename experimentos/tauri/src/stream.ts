import TauriSocket from '@tauri-apps/plugin-websocket'
import { createYahooStream, type SocketEvent, type SocketLike } from '../../../packages/core/provider/yahooStream'
import { log } from './log'

type Mode = 'plugin' | 'webview'
type Listener = (event: SocketEvent) => void

const SYMBOLS = ['AAPL', 'EURUSD=X', 'BTC-USD']

const stats = { opens: 0, closes: 0, subscribes: 0, errors: 0, ticks: new Map<string, number>(), lastBtc: 0 }

const resetStats = (): void => {
  stats.opens = stats.closes = stats.subscribes = stats.errors = stats.lastBtc = 0
  stats.ticks.clear()
}

const countSend = (data: string): void => {
  if (data.includes('"subscribe"')) stats.subscribes += 1
}

const pluginSocket = (url: string): SocketLike => {
  const listeners: Record<string, Listener[]> = { open: [], message: [], close: [], error: [] }
  const emit = (type: string, event: SocketEvent = {}): void => listeners[type].forEach((run) => run(event))
  let socket: TauriSocket | null = null
  let closed = false
  TauriSocket.connect(url).then(
    (connected) => {
      if (closed) return void connected.disconnect()
      socket = connected
      stats.opens += 1
      connected.addListener((message) => {
        if (message.type === 'Text') emit('message', { data: message.data })
        else if (message.type === 'Close') {
          stats.closes += 1
          emit('close')
        }
      })
      emit('open')
    },
    (error: unknown) => {
      stats.errors += 1
      log(`ws(plugin): connect FAILED ${String(error)}`)
      emit('error')
    },
  )
  return {
    send: (data) => {
      if (!socket) throw new Error('not open')
      countSend(data)
      void socket.send(data)
    },
    close: () => {
      closed = true
      void socket?.disconnect()
    },
    addEventListener: (type, listener) => void listeners[type].push(listener),
  }
}

const webviewSocket = (url: string): SocketLike => {
  const socket = new WebSocket(url)
  socket.addEventListener('open', () => (stats.opens += 1))
  socket.addEventListener('close', (event) => {
    stats.closes += 1
    log(`ws(webview): close code=${event.code}`)
  })
  socket.addEventListener('error', () => {
    stats.errors += 1
    log('ws(webview): error')
  })
  return {
    send: (data) => {
      countSend(data)
      socket.send(data)
    },
    close: () => socket.close(),
    addEventListener: (type, listener) =>
      socket.addEventListener(type, (event) => listener({ data: 'data' in event ? event.data : undefined })),
  }
}

export const startStream = (initial: Mode = 'plugin'): void => {
  let mode: Mode = initial
  const select = document.getElementById('mode') as HTMLSelectElement | null
  if (select) select.value = initial
  let current: ReturnType<typeof createYahooStream> | null = null

  const start = (): void => {
    resetStats()
    const connect = mode === 'plugin' ? pluginSocket : webviewSocket
    current = createYahooStream({
      connect,
      onTick: (tick) => {
        stats.ticks.set(tick.symbol, (stats.ticks.get(tick.symbol) ?? 0) + 1)
        if (tick.symbol === 'BTC-USD') stats.lastBtc = tick.price
        const row = document.getElementById(`tick-${tick.symbol}`)
        if (row) {
          row.children[1].textContent = String(tick.price)
          row.children[2].textContent = new Date(tick.time).toISOString().slice(11, 19)
          row.children[3].textContent = String(stats.ticks.get(tick.symbol))
        }
      },
      onError: (error) => log(`ws(${mode}): unreadable message ${String(error)}`),
      setTimer: (run, ms) => window.setTimeout(run, ms),
      clearTimer: (timer) => window.clearTimeout(timer as number),
    })
    current.setSymbols(SYMBOLS)
    log(`ws(${mode}): started symbols=${SYMBOLS.join(',')}`)
  }

  const body = document.getElementById('ticks')
  for (const symbol of SYMBOLS) {
    const row = document.createElement('tr')
    row.id = `tick-${symbol}`
    row.innerHTML = `<td>${symbol}</td><td>-</td><td>-</td><td>0</td>`
    body?.append(row)
  }

  document.getElementById('mode')?.addEventListener('change', (event) => {
    current?.setSymbols([])
    mode = (event.target as HTMLSelectElement).value as Mode
    log(`ws: cambio de modo a ${mode}`)
    start()
  })

  setInterval(() => {
    const count = (symbol: string): number => stats.ticks.get(symbol) ?? 0
    log(
      `ws(${mode}): opens=${stats.opens} closes=${stats.closes} errors=${stats.errors} subscribes=${stats.subscribes} AAPL=${count('AAPL')} EURUSD=X=${count('EURUSD=X')} BTC-USD=${count('BTC-USD')} lastBTC=${stats.lastBtc}`,
    )
  }, 60_000)

  start()
}
