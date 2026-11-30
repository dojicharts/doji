// The browser's EventSource, as far as doji uses it, over node:http: for the tests, which have no browser.
// Not over fetch with a signal: Node's fetch refuses the AbortSignal of jsdom.
import { type ClientRequest, request } from 'node:http'

type Message = { type: string; data: string }

type Listener = (event: Message) => void

// A listener that fails is reported as the browser reports it, and the stream goes on.
const call = (listener: () => void): void => {
  try {
    listener()
  } catch (error) {
    queueMicrotask(() => {
      throw error
    })
  }
}

export const createEventSource = (base: string, opened: { close: () => void }[]) =>
  class NodeEventSource {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSED = 2
    readyState = 0
    onopen: (() => void) | null = null
    onmessage: Listener | null = null
    onerror: (() => void) | null = null
    private readonly listeners = new Map<string, Listener[]>()
    private readonly sent: ClientRequest

    constructor(url: string) {
      opened.push(this)
      let buffer = ''
      this.sent = request(new URL(url, base), { headers: { Accept: 'text/event-stream' } }, (response) => {
        if (response.statusCode !== 200) {
          response.resume()
          this.fail()
          return
        }
        this.readyState = NodeEventSource.OPEN
        call(() => this.onopen?.())
        response.setEncoding('utf8')
        response.on('data', (chunk: string) => {
          const blocks = (buffer + chunk).split('\n\n')
          buffer = blocks.pop() ?? ''
          blocks.forEach((block) => this.dispatch(block))
        })
        response.on('end', () => this.fail())
        response.on('error', () => this.fail())
      })
      this.sent.on('error', () => this.fail())
      this.sent.end()
    }

    addEventListener(type: string, listener: Listener): void {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
    }

    close(): void {
      this.readyState = NodeEventSource.CLOSED
      this.sent.destroy()
    }

    // The browser would connect again by itself: the tests need no more than an end.
    private fail(): void {
      if (this.readyState === NodeEventSource.CLOSED) return
      this.close()
      call(() => this.onerror?.())
    }

    private dispatch(block: string): void {
      if (this.readyState === NodeEventSource.CLOSED) return
      const lines = block.split('\n')
      const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice('data:'.length).trimStart())
      if (data.length === 0) return
      const type = lines.find((line) => line.startsWith('event:'))?.slice('event:'.length).trim() ?? 'message'
      const message = { type, data: data.join('\n') }
      if (type === 'message') call(() => this.onmessage?.(message))
      this.listeners.get(type)?.forEach((listener) => call(() => listener(message)))
    }
  }
