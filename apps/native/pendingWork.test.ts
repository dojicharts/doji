import { expect, test } from 'vitest'
import { createPendingWork } from './pendingWork'

const later = <Result>(result: Result, ms: number) => new Promise<Result>((done) => setTimeout(() => done(result), ms))

test('Should be settled at once with nothing pending', async () => {
  await expect(createPendingWork().settled()).resolves.toBeUndefined()
})

test('Should give back the work it tracks', async () => {
  const work = createPendingWork()
  expect(await work.track(Promise.resolve(7))).toBe(7)
  await expect(work.track(Promise.reject(new Error('no')))).rejects.toThrow('no')
})

test('Should wait for the work tracked', async () => {
  const work = createPendingWork()
  let done = false
  work.track(later(1, 20).then(() => void (done = true)))
  await work.settled()
  expect(done).toBe(true)
})

test('Should wait for work tracked while it waited', async () => {
  const work = createPendingWork()
  const finished: string[] = []
  work.track(
    later(1, 10).then(() => {
      finished.push('first')
      work.track(later(2, 20).then(() => void finished.push('second')))
    }),
  )
  await work.settled()
  expect(finished).toEqual(['first', 'second'])
})

test('Should settle though the work fails', async () => {
  const work = createPendingWork()
  const failed = work.track(later(1, 5).then(() => Promise.reject(new Error('no'))))
  failed.catch(() => undefined)
  await expect(work.settled()).resolves.toBeUndefined()
})
