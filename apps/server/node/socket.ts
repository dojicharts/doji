import type { OpenSocket } from '../../../packages/core/ports'

export const openNodeSocket: OpenSocket = (url) => {
  const socket = new WebSocket(url)
  return {
    send: (data) => socket.send(data),
    close: () => socket.close(),
    addEventListener: (type, listener) =>
      socket.addEventListener(type, (event) => listener({ data: 'data' in event ? event.data : undefined })),
  }
}
