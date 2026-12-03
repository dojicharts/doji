import { expect, test } from 'vitest'
import { isMissingSecret } from '../../../packages/core/secrets'
import type { Invoke } from './failure'
import { createTauriSecrets } from './secrets'

const withAnswers = (answers: Record<string, () => unknown>) => {
  const calls: { command: string; args: Record<string, unknown> | undefined }[] = []
  const invoke: Invoke = async <Result>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args })
    return answers[command]() as Result
  }
  return { invoke, calls }
}

test('Should reject a missing secret with missingSecret, which reads as signed out', async () => {
  const { invoke } = withAnswers({
    secret_load: () => {
      throw { kind: 'missing', message: 'google does not exist' }
    },
  })
  const error = await createTauriSecrets(invoke)('google').load().catch((found: unknown) => found)
  expect(isMissingSecret(error)).toBe(true)
})

test('Should reject a secret that cannot be read as an error that is not a missing one', async () => {
  const { invoke } = withAnswers({
    secret_load: () => {
      throw { kind: 'failed', message: 'permission denied' }
    },
  })
  const error = await createTauriSecrets(invoke)('google').load().catch((found: unknown) => found)
  expect(error).toBeInstanceOf(Error)
  expect(isMissingSecret(error)).toBe(false)
})

test('Should load a secret as the JSON it holds', async () => {
  const { invoke, calls } = withAnswers({ secret_load: () => '{"token":"abc"}' })
  expect(await createTauriSecrets(invoke)('telegram').load()).toEqual({ token: 'abc' })
  expect(calls).toEqual([{ command: 'secret_load', args: { name: 'telegram' } }])
})

test('Should reject a secret that is not JSON with a SyntaxError', async () => {
  const { invoke } = withAnswers({ secret_load: () => 'not json' })
  await expect(createTauriSecrets(invoke)('backup').load()).rejects.toBeInstanceOf(SyntaxError)
})

test('Should save the secret as JSON text', async () => {
  const { invoke, calls } = withAnswers({ secret_save: () => undefined })
  await createTauriSecrets(invoke)('backup').save({ finnhub: 'k' })
  expect(calls).toEqual([{ command: 'secret_save', args: { name: 'backup', text: '{"finnhub":"k"}' } }])
})

test('Should clear a secret', async () => {
  const { invoke, calls } = withAnswers({ secret_clear: () => undefined })
  await createTauriSecrets(invoke)('google').clear()
  expect(calls).toEqual([{ command: 'secret_clear', args: { name: 'google' } }])
})
