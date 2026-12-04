import { expect, test } from 'vitest'
import { type AnswerReturn, type ListenReturns, answerGoogleReturns, createTauriGoogleReturn } from './googleReturn'
import type { Invoke } from './failure'

type Call = { command: string; args: Record<string, unknown> | undefined }

const withAnswers = (answers: Record<string, () => unknown> = {}) => {
  const calls: Call[] = []
  const invoke: Invoke = async <Result>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args })
    const answer = answers[command]
    return answer?.() as Result
  }
  return { invoke, calls }
}

test('Should ask Rust for the return address and give it as the callback on 127.0.0.1', async () => {
  const { invoke, calls } = withAnswers({ google_return_open: () => 51234 })
  const address = await createTauriGoogleReturn(invoke).open()
  expect(address).toBe('http://127.0.0.1:51234/oauth/google')
  expect(calls).toEqual([{ command: 'google_return_open', args: undefined }])
})

test('Should reject with an Error when Rust cannot listen', async () => {
  const { invoke } = withAnswers({
    google_return_open: () => {
      throw { kind: 'failed', message: 'doji could not listen for Google: in use' }
    },
  })
  const failure = await createTauriGoogleReturn(invoke)
    .open()
    .then(
      () => null,
      (error: unknown) => error,
    )
  expect(failure).toBeInstanceOf(Error)
  expect((failure as Error).message).toBe('doji could not listen for Google: in use')
})

test('Should tell Rust to stop listening, even when Rust fails', async () => {
  const { invoke, calls } = withAnswers({
    google_return_close: () => {
      throw { kind: 'failed', message: 'no' }
    },
  })
  createTauriGoogleReturn(invoke).close()
  await new Promise((done) => setTimeout(done, 0))
  expect(calls).toEqual([{ command: 'google_return_close', args: undefined }])
})

const listening = () => {
  const handlers = new Map<string, (event: { payload: { id: number; query: string } }) => void>()
  const listen: ListenReturns = async (name, handler) => {
    handlers.set(name, handler)
    return () => handlers.delete(name)
  }
  const hear = (id: number, query: string) => handlers.get('doji:google-return')?.({ payload: { id, query } })
  return { listen, hear, handlers }
}

const settled = () => new Promise((done) => setTimeout(done, 0))

test('Should answer each return Rust hears with its result and page', async () => {
  const { invoke, calls } = withAnswers()
  const { listen, hear } = listening()
  const queries: string[] = []
  const answer: AnswerReturn = async (query) => {
    queries.push(query.toString())
    return { result: 'ok', page: '<p>done</p>' }
  }
  await answerGoogleReturns(listen, invoke, answer, 'en')
  hear(7, 'code=abc&state=xyz')
  hear(8, 'error=access_denied&state=xyz')
  await settled()
  expect(queries).toEqual(['code=abc&state=xyz', 'error=access_denied&state=xyz'])
  expect(calls).toEqual([
    { command: 'google_return_answer', args: { id: 7, result: 'ok', page: '<p>done</p>' } },
    { command: 'google_return_answer', args: { id: 8, result: 'ok', page: '<p>done</p>' } },
  ])
})

test('Should answer unavailable when the return cannot be dealt with', async () => {
  const { invoke, calls } = withAnswers()
  const { listen, hear } = listening()
  await answerGoogleReturns(
    listen,
    invoke,
    async () => {
      throw new Error('broken')
    },
    'en',
  )
  hear(3, 'code=abc')
  await settled()
  expect(calls).toHaveLength(1)
  expect(calls[0].command).toBe('google_return_answer')
  expect(calls[0].args).toMatchObject({ id: 3, result: 'unavailable' })
  expect(String(calls[0].args?.page)).toContain("Google didn't finish the sign-in")
  expect(String(calls[0].args?.page)).not.toContain('href=')
})

test('Should answer unavailable in the language it is given', async () => {
  const { invoke, calls } = withAnswers()
  const { listen, hear } = listening()
  await answerGoogleReturns(
    listen,
    invoke,
    async () => {
      throw new Error('broken')
    },
    'es',
  )
  hear(4, 'code=abc')
  await settled()
  expect(String(calls[0].args?.page)).toContain('<html lang="es">')
  expect(String(calls[0].args?.page)).toContain('Google no terminó el inicio de sesión')
})
