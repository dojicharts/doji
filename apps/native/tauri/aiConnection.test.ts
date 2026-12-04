import { expect, test, vi } from 'vitest'
import type { AiHost } from '../aiApps'
import { type ListenRequests, answerAiApps } from './aiConnection'
import type { Invoke } from './failure'

type Call = { command: string; args: Record<string, unknown> | undefined }

const setup = (answers: Record<string, () => unknown> = {}, host: AiHost = { handle: async () => '{"id":1}' }) => {
  const calls: Call[] = []
  let handler: Parameters<ListenRequests>[1] = () => undefined
  const invoke: Invoke = async <Result>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args })
    return answers[command]?.() as Result
  }
  const listen: ListenRequests = async (event, hear) => {
    calls.push({ command: `listen ${event}`, args: undefined })
    handler = hear
  }
  const settled = () => new Promise<void>((done) => setTimeout(done, 5))
  return { invoke, listen, calls, host, ask: (payload: { id: number; session: string; message: string }) => handler({ payload }), settled }
}

test('Should take a request before answering it, and answer through Rust', async () => {
  const handled: string[][] = []
  const host: AiHost = {
    handle: async (session, message) => {
      handled.push([session, message])
      return '{"jsonrpc":"2.0","id":1,"result":{}}'
    },
  }
  const fake = setup({ mcp_take: () => true }, host)
  await answerAiApps(fake.listen, fake.invoke, host)
  fake.ask({ id: 7, session: 's', message: '{"id":1}' })
  await fake.settled()
  expect(handled).toEqual([['s', '{"id":1}']])
  expect(fake.calls.slice(2)).toEqual([
    { command: 'mcp_take', args: { id: 7 } },
    { command: 'mcp_answer', args: { id: 7, message: '{"jsonrpc":"2.0","id":1,"result":{}}' } },
  ])
})

test('Should not run a request that Rust no longer waits for', async () => {
  const handled: string[] = []
  const fake = setup({ mcp_take: () => false }, {
      handle: async (_, message) => {
        handled.push(message)
        return null
      },
    })
  await answerAiApps(fake.listen, fake.invoke, fake.host)
  fake.ask({ id: 7, session: 's', message: '{"id":1}' })
  await fake.settled()
  expect(handled).toEqual([])
  expect(fake.calls.map((call) => call.command)).not.toContain('mcp_answer')
})

test('Should open the door only after it listens', async () => {
  const fake = setup()
  await answerAiApps(fake.listen, fake.invoke, fake.host)
  expect(fake.calls.map((call) => call.command)).toEqual(['listen doji:mcp', 'mcp_open'])
})

test('Should answer an error with the id of the request when the tools fail', async () => {
  const fake = setup({ mcp_take: () => true }, {
    handle: async () => {
      throw new Error('broken')
    },
  })
  await answerAiApps(fake.listen, fake.invoke, fake.host)
  fake.ask({ id: 7, session: 's', message: '{"jsonrpc":"2.0","id":4,"method":"ping"}' })
  await fake.settled()
  const answered = fake.calls.find((call) => call.command === 'mcp_answer')
  expect(JSON.parse(answered?.args?.message as string)).toEqual({
    jsonrpc: '2.0',
    id: 4,
    error: { code: -32603, message: 'doji could not answer' },
  })
})

test('Should tell Rust there is no answer to a notification', async () => {
  const fake = setup({ mcp_take: () => true }, { handle: async () => null })
  await answerAiApps(fake.listen, fake.invoke, fake.host)
  fake.ask({ id: 7, session: 's', message: '{"jsonrpc":"2.0","method":"notifications/initialized"}' })
  await fake.settled()
  expect(fake.calls.find((call) => call.command === 'mcp_answer')?.args).toEqual({ id: 7, message: null })
})

test('Should go on without the door when Rust cannot open it', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const failure = new Error('no port')
  const fake = setup({
    mcp_open: () => {
      throw failure
    },
  })
  await expect(answerAiApps(fake.listen, fake.invoke, fake.host)).resolves.toBeUndefined()
  expect(logged).toHaveBeenCalledWith('Could not open the door for AI apps:', failure)
  logged.mockRestore()
})
