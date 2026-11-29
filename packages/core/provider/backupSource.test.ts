import { expect, test } from 'vitest'
import { type BackupFetch, askJson, askWithin } from './backupSource'
import { createRequestBudget } from './requestBudget'

const URL_WITH_KEY = 'https://backup.example/query?apikey=abcdef0123456789'

const answering =
  (status: number, body = '{}'): BackupFetch =>
  async () => ({ status, text: async () => body })

test('Should read what the provider answers', async () => {
  expect(await askJson(answering(200, '{"c":1}'), URL_WITH_KEY, 'Backup')).toEqual({ c: 1 })
})

test('Should tell why an answer is of no use without giving away the key or what the provider said', async () => {
  const failing: BackupFetch = async (url) => {
    throw new Error(`could not reach ${url}`)
  }
  const cases: [BackupFetch, string][] = [
    [failing, 'unavailable'],
    [answering(401, 'bad key abcdef0123456789'), 'unavailable'],
    [answering(403), 'unavailable'],
    [answering(429, 'slow down abcdef0123456789'), 'rate_limited'],
    [answering(200, 'not json abcdef0123456789'), 'unavailable'],
  ]
  for (const [fetch, kind] of cases) {
    const error = (await askJson(fetch, URL_WITH_KEY, 'Backup').catch((thrown: unknown) => thrown)) as Error
    expect(error).toMatchObject({ kind })
    expect(error.message).not.toMatch(/abcdef|example|slow down|bad key/)
  }
})

test('Should leave a provider alone for a minute after it says it has had too many requests', async () => {
  const clock = { ms: Date.parse('2026-11-29T12:00:00Z') }
  const budget = createRequestBudget([{ max: 10, ms: 1000 }], () => new Date(clock.ms))
  let asked = 0
  const refusing: BackupFetch = async () => {
    asked += 1
    return { status: 429, text: async () => '' }
  }
  const ask = () => askWithin(budget, refusing, URL_WITH_KEY, 'Backup')
  await expect(ask()).rejects.toMatchObject({ kind: 'rate_limited' })
  clock.ms += 59_999
  await expect(ask()).rejects.toMatchObject({ kind: 'rate_limited' })
  expect(asked).toBe(1)
  clock.ms += 1
  await expect(ask()).rejects.toMatchObject({ kind: 'rate_limited' })
  expect(asked).toBe(2)
})
