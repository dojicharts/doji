import { expect, test } from 'vitest'
import type { Invoke } from './failure'
import { createTauriDesktop } from './desktop'

test('Should ask the app whether it starts with the computer, and tell it to', async () => {
  const calls: { command: string; args: Record<string, unknown> | undefined }[] = []
  const invoke: Invoke = async <Result>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args })
    return (command === 'start_at_login' ? false : args?.on) as Result
  }
  const { startAtLogin } = createTauriDesktop(invoke, 'macos')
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
  await createTauriDesktop(invoke, 'macos').menuTexts({ open: 'Abrir doji', quit: 'Salir de doji' })
  expect(calls).toEqual([{ command: 'menu_texts', args: { open: 'Abrir doji', quit: 'Salir de doji' } }])
})

test('Should reject with an Error when the app cannot give the texts to its menus', async () => {
  const invoke: Invoke = async () => {
    throw { kind: 'failed', message: 'no menu' }
  }
  await expect(createTauriDesktop(invoke, 'macos').menuTexts({ open: 'a', quit: 'b' })).rejects.toMatchObject({ message: 'no menu' })
})

test('Should reject with an Error when the app cannot change it', async () => {
  const invoke: Invoke = async () => {
    throw { kind: 'failed', message: 'no autostart' }
  }
  await expect(createTauriDesktop(invoke, 'macos').startAtLogin.set(true)).rejects.toMatchObject({ message: 'no autostart' })
})

const FAILED = 'doji could not save {name}: {message}'

const sentTo = (answer: () => unknown) => {
  const calls: { command: string; args: Record<string, unknown> | undefined }[] = []
  const invoke: Invoke = async <Result>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args })
    return answer() as Result
  }
  return { calls, desktop: createTauriDesktop(invoke, 'macos') }
}

const saveFile = (desktop: ReturnType<typeof createTauriDesktop>) => {
  if (!desktop.saveFile) throw new Error('no saveFile')
  return desktop.saveFile
}

test('Should send the app the name and the bytes of the file in base64', async () => {
  const bytes = new Uint8Array(100_000 + 256)
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = index < 256 ? index : (index * 7) % 256
  const { calls, desktop } = sentTo(() => true)
  expect(await saveFile(desktop)('Lista ñ.csv', new Blob([bytes]), FAILED)).toBe(true)
  expect(calls).toEqual([{ command: 'save_file', args: { name: 'Lista ñ.csv', content: Buffer.from(bytes).toString('base64'), failed: FAILED } }])
})

test('Should send an empty file as empty content', async () => {
  const { calls, desktop } = sentTo(() => true)
  await saveFile(desktop)('vacio.txt', new Blob([]), FAILED)
  expect(calls[0].args).toEqual({ name: 'vacio.txt', content: '', failed: FAILED })
})

test('Should say false when the person cancels', async () => {
  const { desktop } = sentTo(() => false)
  expect(await saveFile(desktop)('nota.txt', new Blob(['hola']), FAILED)).toBe(false)
})

test('Should reject with an Error when the app cannot save', async () => {
  const invoke: Invoke = async () => {
    throw { kind: 'failed', message: 'disk full' }
  }
  const rejected = saveFile(createTauriDesktop(invoke, 'macos'))('nota.txt', new Blob(['hola']), FAILED)
  await expect(rejected).rejects.toBeInstanceOf(Error)
  await expect(rejected).rejects.toMatchObject({ message: 'disk full' })
})

test('Should ask the app for the program of the AI apps, with its argument and the system', async () => {
  const calls: { command: string; args: Record<string, unknown> | undefined }[] = []
  const invoke: Invoke = async <Result>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args })
    return { command: '/Applications/doji.app/Contents/MacOS/doji', temporary: false } as Result
  }
  expect(await createTauriDesktop(invoke, 'macos').aiSetup?.()).toEqual({
    command: '/Applications/doji.app/Contents/MacOS/doji',
    temporary: false,
    args: ['--mcp'],
    system: 'macos',
  })
  expect(calls).toEqual([{ command: 'mcp_command', args: undefined }])
})

test('Should reject with an Error when the app cannot tell the program of the AI apps', async () => {
  const invoke: Invoke = async () => {
    throw { kind: 'failed', message: 'no path' }
  }
  const failure = await createTauriDesktop(invoke, 'linux').aiSetup?.().then(
    () => null,
    (error: unknown) => error,
  )
  expect(failure).toBeInstanceOf(Error)
})
