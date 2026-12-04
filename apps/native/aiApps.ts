import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { type JSONRPCMessage, type RequestId, isJSONRPCRequest } from '@modelcontextprotocol/sdk/types.js'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Doji } from '../../packages/core/createDoji'
import { createDojiApi } from '../../packages/mcp/dojiApi'
import { createDojiServer } from '../../packages/mcp/tools'
import { newId } from '../../packages/ui/domain/newId'

// The AI apps use the same tools as the doji of the repository, run here, in the window, where doji itself lives.
// Rust only carries their messages: it listens on 127.0.0.1 and the page answers.
export type AskDoji = (request: { method: string; path: string; query: URLSearchParams; body: unknown }) => ReturnType<Doji['api']>

const NO_BODY = [204, 205, 304]
const PARSE_ERROR = -32700
const INVALID_REQUEST = -32600
const INTERNAL_ERROR = -32603

const json = (status: number, body: unknown): Response =>
  new Response(NO_BODY.includes(status) ? null : JSON.stringify(body ?? null), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

// The fetch of the tools, answered by doji in this very page. Going through JSON is also the copy: the tools never share
// an object with core, as the repository's tools never do across the network. It never throws, so that a failure is not
// told as "doji is not running".
export const inPageFetch =
  (ask: AskDoji) =>
  async (url: string, init?: RequestInit): Promise<Response> => {
    try {
      const target = new URL(url)
      const result = await ask({
        method: init?.method ?? 'GET',
        path: target.pathname,
        query: target.searchParams,
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
      })
      if ('image' in result) return json(404, { error: 'not_found' })
      return json(result.status, result.body)
    } catch {
      return json(500, { error: 'unavailable' })
    }
  }

type Answer = (message: JSONRPCMessage | null) => void

const failureMessage = (code: number, message: string, id: RequestId | null): JSONRPCMessage =>
  ({ jsonrpc: '2.0', id, error: { code, message } }) as JSONRPCMessage

const isRequestId = (id: unknown): id is RequestId => typeof id === 'string' || typeof id === 'number'

// The transport of one AI app. Each message comes in through deliver, which gives back the answer to it, if it has one.
export type PageTransport = Transport & { deliver: (message: JSONRPCMessage) => Promise<JSONRPCMessage | null> }

export const createPageTransport = (): PageTransport => {
  const pending = new Map<RequestId, Answer>()
  const transport: PageTransport = {
    start: async () => undefined,
    // A request still running gets an answer by its id, not silence: its app is waiting for one.
    close: async () => {
      pending.forEach((answer, id) => answer(failureMessage(INTERNAL_ERROR, 'doji forgot this session', id)))
      pending.clear()
      transport.onclose?.()
    },
    // What the server says apart from an answer (a notification, a request of its own) has no one to read it.
    send: async (message) => {
      if (!('id' in message) || message.id === undefined || 'method' in message) return
      const answer = pending.get(message.id)
      pending.delete(message.id)
      answer?.(message)
    },
    deliver: (message) => {
      if (isJSONRPCRequest(message)) {
        return new Promise((answer) => {
          pending.set(message.id, answer)
          transport.onmessage?.(message)
        })
      }
      // Something that asks for an answer but is no request the server would answer.
      if ('method' in message && 'id' in message) {
        const { id } = message as { id: unknown }
        return Promise.resolve(failureMessage(INVALID_REQUEST, 'Invalid request', isRequestId(id) ? id : null))
      }
      // The server sends no answer to a request that was cancelled, and its app no longer waits for one.
      if ('method' in message && message.method === 'notifications/cancelled') {
        const id = (message.params as { requestId?: unknown } | undefined)?.requestId
        if (isRequestId(id)) {
          pending.get(id)?.(null)
          pending.delete(id)
        }
      }
      transport.onmessage?.(message)
      return Promise.resolve(null)
    },
  }
  return transport
}

export type AiHost = { handle: (session: string, text: string) => Promise<string | null> }

const failure = (code: number, message: string, id: RequestId | null = null): string =>
  JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } })

// One server for each AI app, told apart by the session the bridge gives. The oldest is forgotten past the limit.
export const createAiHost = ({ makeServer, limit = 8 }: { makeServer: () => McpServer; limit?: number }): AiHost => {
  const sessions = new Map<string, { transport: PageTransport; server: McpServer }>()

  const sessionOf = async (name: string) => {
    const known = sessions.get(name)
    if (known) {
      sessions.delete(name)
      sessions.set(name, known)
      return known
    }
    const transport = createPageTransport()
    const server = makeServer()
    const session = { transport, server }
    sessions.set(name, session)
    await server.connect(transport)
    while (sessions.size > limit) {
      const [oldest] = sessions.keys()
      const forgotten = sessions.get(oldest)
      sessions.delete(oldest)
      void forgotten?.server.close().catch(() => undefined)
    }
    return session
  }

  const handle = async (name: string, text: string): Promise<string | null> => {
    let message: unknown
    try {
      message = JSON.parse(text)
    } catch {
      return failure(PARSE_ERROR, 'Parse error')
    }
    if (Array.isArray(message)) return failure(INVALID_REQUEST, 'Batches are not supported')
    if (typeof message !== 'object' || message === null) return failure(INVALID_REQUEST, 'Invalid request')
    const { transport } = await sessionOf(name)
    const answer = await transport.deliver(message as JSONRPCMessage)
    return answer === null ? null : JSON.stringify(answer)
  }

  return { handle }
}

export const aiToolsFor = (ask: AskDoji, version: string) => (): McpServer =>
  createDojiServer({ api: createDojiApi({ baseUrl: 'http://doji', fetch: inPageFetch(ask) }), newId, version })
