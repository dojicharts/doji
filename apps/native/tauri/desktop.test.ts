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

test('Should give the app the texts of its menus', async () => {
  const calls: { command: string; args: Record<string, unknown> | undefined }[] = []
  const invoke: Invoke = async <Result>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args })
    return undefined as Result
  }
  await createTauriDesktop(invoke).menuTexts({ open: 'Abrir doji', quit: 'Salir de doji' })
  expect(calls).toEqual([{ command: 'menu_texts', args: { open: 'Abrir doji', quit: 'Salir de doji' } }])
})

test('Should reject with an Error when the app cannot give the texts to its menus', async () => {
  const invoke: Invoke = async () => {
    throw { kind: 'failed', message: 'no menu' }
  }
  await expect(createTauriDesktop(invoke).menuTexts({ open: 'a', quit: 'b' })).rejects.toMatchObject({ message: 'no menu' })
})

test('Should reject with an Error when the app cannot change it', async () => {
  const invoke: Invoke = async () => {
    throw { kind: 'failed', message: 'no autostart' }
  }
  await expect(createTauriDesktop(invoke).startAtLogin.set(true)).rejects.toMatchObject({ message: 'no autostart' })
})
