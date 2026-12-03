import { expect, test } from 'vitest'
import type { Invoke } from './failure'
import { createTauriDesktop } from './desktop'

test('Should ask the app whether it starts with the computer, and tell it to', async () => {
  const calls: { command: string; args: Record<string, unknown> | undefined }[] = []
  const invoke: Invoke = async <Result>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args })
    return (command === 'start_at_login' ? false : args?.on) as Result
  }
  const { startAtLogin } = createTauriDesktop(invoke)
  expect(await startAtLogin.get()).toBe(false)
  expect(await startAtLogin.set(true)).toBe(true)
  expect(calls).toEqual([
    { command: 'start_at_login', args: undefined },
    { command: 'set_start_at_login', args: { on: true } },
  ])
})

test('Should reject with an Error when the app cannot change it', async () => {
  const invoke: Invoke = async () => {
    throw { kind: 'failed', message: 'no autostart' }
  }
  await expect(createTauriDesktop(invoke).startAtLogin.set(true)).rejects.toMatchObject({ message: 'no autostart' })
})
