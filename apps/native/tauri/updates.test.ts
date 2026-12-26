import { expect, test } from 'vitest'
import type { Invoke } from './failure'
import { type ListenUpdates, createTauriUpdates } from './updates'

type Call = { command: string; args: Record<string, unknown> | undefined }

const texts = { title: 'doji {version} is ready', installed: 'i', onQuit: 'q', password: 'p' }

const settled = () => new Promise((done) => setTimeout(done))

const withAnswers = (answers: Record<string, unknown> = {}) => {
  const calls: Call[] = []
  const invoke: Invoke = async <Result>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args })
    return answers[command] as Result
  }
  const listeners = new Map<string, () => void>()
  const unlistened: string[] = []
  const listen: ListenUpdates = async (name, handler) => {
    listeners.set(name, handler)
    return () => {
      unlistened.push(name)
      listeners.delete(name)
    }
  }
  return { updates: createTauriUpdates(invoke, listen), calls, listeners, unlistened }
}

test('Should call the command of each thing it asks of the app, with its arguments', async () => {
  const { updates, calls } = withAnswers({ update_waiting: '0.5.0' })
  expect(await updates.waiting()).toBe('0.5.0')
  await updates.restart()
  await updates.texts(texts)
  expect(calls).toEqual([
    { command: 'update_waiting', args: undefined },
    { command: 'update_restart', args: undefined },
    { command: 'update_texts', args: { texts } },
  ])
})

test('Should call once it is listening and each time a version is ready, until it stops', async () => {
  const { updates, listeners, unlistened } = withAnswers()
  let heard = 0
  const stop = updates.onWaiting(() => (heard += 1))
  expect(heard).toBe(0)
  await settled()
  expect(heard).toBe(1)
  listeners.get('doji:update-ready')?.()
  expect(heard).toBe(2)
  stop()
  expect(unlistened).toEqual(['doji:update-ready'])
})

test('Should stop listening, and not call, when it stops before the app has registered the listener', async () => {
  const { updates, unlistened } = withAnswers()
  let heard = 0
  updates.onWaiting(() => (heard += 1))()
  await settled()
  expect(unlistened).toEqual(['doji:update-ready'])
  expect(heard).toBe(0)
})

test('Should still call once when the listener cannot be registered', async () => {
  const updates = createTauriUpdates(async () => undefined as never, async () => {
    throw new Error('no events')
  })
  let heard = 0
  const stop = updates.onWaiting(() => (heard += 1))
  await settled()
  expect(heard).toBe(1)
  expect(stop).not.toThrow()
})

test('Should reject with an Error when the app refuses', async () => {
  const invoke: Invoke = async () => {
    throw { kind: 'refused', message: 'no update is waiting' }
  }
  const updates = createTauriUpdates(invoke, async () => () => undefined)
  await expect(updates.restart()).rejects.toMatchObject({ message: 'no update is waiting', kind: 'refused' })
  await expect(updates.waiting()).rejects.toBeInstanceOf(Error)
  await expect(updates.texts(texts)).rejects.toBeInstanceOf(Error)
})
