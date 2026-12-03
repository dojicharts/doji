import { expect, test } from 'vitest'
import { closeWhenSaved } from './closing'

const steps = (settled: () => Promise<void> = async () => undefined) => {
  const log: string[] = []
  const closing = closeWhenSaved({
    leave: () => void log.push('leave'),
    settled: async () => {
      log.push('wait')
      await settled()
      log.push('settled')
    },
    done: () => void log.push('done'),
  })
  return { log, closing }
}

test('Should leave the page before it waits for the saves', async () => {
  const { log, closing } = steps()
  await closing()
  expect(log.slice(0, 2)).toEqual(['leave', 'wait'])
})

test('Should close once the saves are done', async () => {
  let finish: () => void = () => undefined
  const { log, closing } = steps(() => new Promise<void>((done) => (finish = done)))
  const closed = closing()
  await Promise.resolve()
  expect(log).toEqual(['leave', 'wait'])
  finish()
  await closed
  expect(log).toEqual(['leave', 'wait', 'settled', 'done'])
})

test('Should close though waiting fails', async () => {
  const { log, closing } = steps(() => Promise.reject(new Error('no')))
  await closing().catch(() => undefined)
  expect(log).toContain('done')
})

test('Should close once when told twice', async () => {
  const { log, closing } = steps()
  await Promise.all([closing(), closing()])
  await closing()
  expect(log.filter((step) => step === 'done')).toHaveLength(1)
  expect(log.filter((step) => step === 'leave')).toHaveLength(1)
})
