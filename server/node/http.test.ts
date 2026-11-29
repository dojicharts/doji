import { afterEach, expect, test, vi } from 'vitest'
import { createNodeHttp } from './http'

afterEach(() => {
  vi.unstubAllGlobals()
})

test("Should ask with Node's fetch for what it is given and hand back its answer", async () => {
  const asked: [string, RequestInit][] = []
  const answer = new Response('{"ok":true}', { status: 201 })
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    asked.push([url, init])
    return answer
  })
  const http = createNodeHttp(8_000)
  const request = { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'hola' }
  expect(await http('https://example.test/a', request)).toBe(answer)
  expect(await http('https://example.test/b')).toBe(answer)
  expect(asked).toEqual([
    ['https://example.test/a', { ...request, signal: expect.any(AbortSignal) }],
    ['https://example.test/b', { signal: expect.any(AbortSignal) }],
  ])
})

test('Should give up on an answer that takes too long', async () => {
  vi.stubGlobal(
    'fetch',
    (_url: string, init: RequestInit) =>
      new Promise<never>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      }),
  )
  await expect(createNodeHttp(30)('https://example.test/slow')).rejects.toThrow('aborted')
})
