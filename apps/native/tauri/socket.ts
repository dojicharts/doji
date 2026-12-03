import type { OpenSocket, SocketEvent } from '../../../packages/core/ports'

type PluginMessage = { type: string; data?: unknown }

export type PluginSocket = {
  addListener: (listener: (message: PluginMessage | string) => void) => unknown
  send: (data: string) => Promise<void>
  disconnect: () => Promise<void>
}

type Type = 'open' | 'message' | 'close' | 'error'

// The plugin reports a failure of the connection as a text instead of a message.
export const createTauriSocket =
  (connect: (url: string) => Promise<PluginSocket>): OpenSocket =>
  (url) => {
    const listeners: Record<Type, ((event: SocketEvent) => void)[]> = { open: [], message: [], close: [], error: [] }
    let socket: PluginSocket | null = null
    let closed = false

    const emit = (type: Type, event: SocketEvent = {}): void => {
      if (closed) return
      for (const listener of listeners[type]) listener(event)
    }

    connect(url).then(
      (connected) => {
        if (closed) {
          void connected.disconnect().catch(() => undefined)
          return
        }
        socket = connected
        connected.addListener((message) => {
          if (typeof message === 'string') emit('error')
          else if (message.type === 'Text') emit('message', { data: message.data })
          else if (message.type === 'Close') emit('close')
        })
        emit('open')
      },
      () => emit('error'),
    )

    return {
      send: (data) => {
        if (!socket) throw new Error('not open')
        socket.send(data).catch(() => emit('error'))
      },
      close: () => {
        closed = true
        socket?.disconnect().catch(() => undefined)
      },
      addEventListener: (type, listener) => void listeners[type].push(listener),
    }
  }
