import { expect, test } from 'vitest'
import { createBackupKeys } from './backupKey'
import { missingSecret } from './secrets'

const KEY = 'abcdef0123456789abcdef0123456789'
const OTHER = '0123456789abcdef'

const memory = (data: unknown = null) => {
  const box = { data, cleared: 0, changed: 0 }
  const keys = createBackupKeys({
    store: {
      load: async () => {
        if (box.data === null) throw missingSecret('backup')
        return structuredClone(box.data)
      },
      save: async (next) => {
        await new Promise((done) => setTimeout(done, 1))
        box.data = next
      },
      clear: async () => {
        box.cleared += 1
        box.data = null
      },
    },
    changed: () => {
      box.changed += 1
    },
  })
  return { box, keys }
}

const configuredIn = async (keys: ReturnType<typeof memory>['keys']) =>
  (await keys.status()).sources.filter((source) => source.configured).map((source) => source.id)

test('Should keep a key, say only that there is one and forget it', async () => {
  const { box, keys } = memory()
  expect(await keys.status()).toEqual({
    sources: [
      { id: 'twelveData', name: 'Twelve Data', configured: false },
      { id: 'alphaVantage', name: 'Alpha Vantage', configured: false },
      { id: 'finnhub', name: 'Finnhub', configured: false },
    ],
  })
  const saved = await keys.set('finnhub', `  ${KEY} `)
  expect(saved.sources.map((source) => source.configured)).toEqual([false, false, true])
  expect(JSON.stringify(saved)).not.toContain(KEY)
  expect(box.data).toEqual({ finnhub: KEY })
  expect(await keys.get('finnhub')).toBe(KEY)
  expect(await keys.get('twelveData')).toBeNull()
  await keys.clear('finnhub')
  expect(await keys.get('finnhub')).toBeNull()
})

test('Should read the file of when Twelve Data was the only backup, and keep its key under the same name', async () => {
  const { box, keys } = memory({ key: KEY })
  expect(await configuredIn(keys)).toEqual(['twelveData'])
  expect(await keys.get('twelveData')).toBe(KEY)
  await keys.set('finnhub', OTHER)
  expect(box.data).toEqual({ key: KEY, finnhub: OTHER })
  await keys.set('twelveData', OTHER)
  expect(box.data).toEqual({ key: OTHER, finnhub: OTHER })
})

test('Should leave the other keys alone when one is set or removed', async () => {
  const { box, keys } = memory({ key: KEY, finnhub: KEY, alphaVantage: KEY })
  await keys.set('alphaVantage', OTHER)
  expect(box.data).toEqual({ key: KEY, finnhub: KEY, alphaVantage: OTHER })
  await keys.clear('twelveData')
  expect(box.data).toEqual({ finnhub: KEY, alphaVantage: OTHER })
  expect(await configuredIn(keys)).toEqual(['alphaVantage', 'finnhub'])
})

test('Should keep both keys saved at the same time', async () => {
  const { box, keys } = memory()
  await Promise.all([keys.set('finnhub', KEY), keys.set('alphaVantage', OTHER)])
  expect(box.data).toEqual({ finnhub: KEY, alphaVantage: OTHER })
})

test('Should remove the file with the last key', async () => {
  const { box, keys } = memory({ key: KEY, finnhub: OTHER })
  await keys.clear('finnhub')
  expect(box.cleared).toBe(0)
  await keys.clear('twelveData')
  expect(box.cleared).toBe(1)
  expect(box.data).toBeNull()
})

test('Should tell that the keys changed after each change', async () => {
  const { box, keys } = memory()
  await keys.set('finnhub', KEY)
  await keys.clear('finnhub')
  expect(box.changed).toBe(2)
})

test('Should refuse a key that does not look like one and save nothing', async () => {
  const { box, keys } = memory()
  await expect(keys.set('finnhub', 'no vale')).rejects.toMatchObject({ name: 'BackupKeyError' })
  expect(box).toMatchObject({ data: null, changed: 0 })
})

const unreadable = (error: Error) => {
  const written: string[] = []
  const keys = createBackupKeys({
    store: {
      load: async () => {
        throw error
      },
      save: async (data) => void written.push(JSON.stringify(data)),
      clear: async () => void written.push('cleared'),
    },
    changed: () => undefined,
  })
  return { keys, written }
}

test('Should neither write over nor remove a file of keys it could not read', async () => {
  const { keys, written } = unreadable(Object.assign(new Error('permission denied'), { code: 'EACCES' }))
  await expect(keys.set('finnhub', KEY)).rejects.toThrow('permission denied')
  await expect(keys.clear('finnhub')).rejects.toThrow('permission denied')
  expect(written).toEqual([])
  expect(await keys.get('finnhub')).toBeNull()
})

test('Should write a file anew when what it holds is not readable as settings', async () => {
  const { keys, written } = unreadable(new SyntaxError('Unexpected token'))
  await keys.set('finnhub', KEY)
  expect(written).toEqual([JSON.stringify({ finnhub: KEY })])
})

test('Should say when a key cannot be saved and still save the next one', async () => {
  let failing = true
  let data: unknown = null
  const keys = createBackupKeys({
    store: {
      load: async () => data,
      save: async (next) => {
        if (failing) throw new Error('disk full')
        data = next
      },
      clear: async () => undefined,
    },
    changed: () => undefined,
  })
  await expect(keys.set('finnhub', KEY)).rejects.toThrow('disk full')
  failing = false
  await keys.set('finnhub', KEY)
  expect(data).toEqual({ finnhub: KEY })
})
