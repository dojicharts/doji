import { expect, test } from 'vitest'
import type { FiredElsewhere } from '../../../packages/core/alertPlan'
import type { Invoke } from './failure'
import { type Listen, createTauriAlertWatch } from './alertWatch'

type Call = { command: string; args: Record<string, unknown> | undefined }

const plan = { chat: null, lines: [], indicators: [], averages: [] }

const fired: FiredElsewhere = {
  event: { id: 'e1', symbol: 'AAPL', level: 10, price: 11, direction: 'up', at: '2026-12-03T12:00:00.000Z', text: null },
  drawingId: 'h',
  day: '2026-12-03',
}

const withAnswers = (answers: Record<string, unknown> = {}) => {
  const calls: Call[] = []
  const invoke: Invoke = async <Result>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args })
    const answer = answers[command]
    if (typeof answer === 'function') return answer(args) as Result
    return answer as Result
  }
  const listeners = new Map<string, (event: { payload: FiredElsewhere[] }) => void>()
  const unlistened: string[] = []
  const listen: Listen = async (name, handler) => {
    listeners.set(name, handler)
    return () => {
      unlistened.push(name)
      listeners.delete(name)
    }
  }
  return { watch: createTauriAlertWatch(invoke, listen), calls, listeners, unlistened }
}

test('Should call the command of each thing it tells the app, with its arguments', async () => {
  const { watch, calls } = withAnswers()
  const daily = { closes: [1, 2], lastDay: '2026-12-02' }
  await watch.plan(plan)
  await watch.closes('AAPL', daily)
  await watch.closes('MSFT', null)
  await watch.recorded(['e1'], plan)
  expect(calls).toEqual([
    { command: 'alerts_plan', args: { plan } },
    { command: 'alerts_closes', args: { symbol: 'AAPL', daily } },
    { command: 'alerts_closes', args: { symbol: 'MSFT', daily: null } },
    { command: 'alerts_recorded', args: { ids: ['e1'], plan } },
  ])
})

test('Should read what is pending from the app', async () => {
  const { watch, calls } = withAnswers({ alerts_pending: [fired] })
  expect(await watch.pending()).toEqual([fired])
  expect(calls).toEqual([{ command: 'alerts_pending', args: undefined }])
})

test('Should reject with an Error when the app refuses', async () => {
  const invoke: Invoke = async () => {
    throw { kind: 'failed', message: 'no watcher' }
  }
  const watch = createTauriAlertWatch(invoke, async () => () => undefined)
  await expect(watch.plan(plan)).rejects.toMatchObject({ message: 'no watcher', kind: 'failed' })
  await expect(watch.pending()).rejects.toBeInstanceOf(Error)
})

test('Should hear the alerts the app fires, and stop hearing them', async () => {
  const { watch, listeners, unlistened } = withAnswers()
  const heard: FiredElsewhere[][] = []
  const stop = watch.onFired((alerts) => heard.push(alerts))
  await Promise.resolve()
  listeners.get('doji:alerts-fired')?.({ payload: [fired] })
  expect(heard).toEqual([[fired]])
  stop()
  expect(unlistened).toEqual(['doji:alerts-fired'])
})

test('Should stop hearing at once when it stops before the app has registered the listener', async () => {
  const { watch, unlistened } = withAnswers()
  watch.onFired(() => undefined)()
  await Promise.resolve()
  await Promise.resolve()
  expect(unlistened).toEqual(['doji:alerts-fired'])
})

test('Should go on when the listener cannot be registered', async () => {
  const watch = createTauriAlertWatch(async () => undefined as never, async () => {
    throw new Error('no events')
  })
  const stop = watch.onFired(() => undefined)
  await Promise.resolve()
  expect(stop).not.toThrow()
})
