import type { AiHost } from '../aiApps'
import type { Invoke } from './failure'

type Request = { id: number; session: string; message: string }

export type ListenRequests = (event: string, handler: (event: { payload: Request }) => void) => Promise<unknown>

const INTERNAL_ERROR = -32603

// What the AI hears when the tools fail in a way that is nobody's to fix: the request is still answered, by its id.
const internalError = (message: string): string => {
  let id: unknown = null
  try {
    id = (JSON.parse(message) as { id?: unknown }).id ?? null
  } catch {
    // Not JSON: it has no id to answer to.
  }
  return JSON.stringify({ jsonrpc: '2.0', id, error: { code: INTERNAL_ERROR, message: 'doji could not answer' } })
}

// Rust listens for the AI apps and hands each request to the page. The page takes it first, and Rust says whether it still waits
// for it: a request it gave up on (the page was asleep) is never run later.
export const answerAiApps = async (listen: ListenRequests, invoke: Invoke, host: AiHost): Promise<void> => {
  await listen('doji:mcp', ({ payload }) => {
    void (async () => {
      if (!(await invoke<boolean>('mcp_take', { id: payload.id }))) return
      const answer = await host.handle(payload.session, payload.message).catch(() => internalError(payload.message))
      await invoke('mcp_answer', { id: payload.id, message: answer })
    })().catch((error: unknown) => console.error('Could not answer an AI app:', error))
  })
  // Only now that the page listens may Rust accept an AI app. Without the door doji still works, so it opens anyway.
  await invoke('mcp_open').catch((error: unknown) => console.error('Could not open the door for AI apps:', error))
}
