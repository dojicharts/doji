import { afterEach, expect, test, vi } from 'vitest'
import { newId, randomBytes } from './random'

afterEach(() => {
  vi.restoreAllMocks()
})

test('Should draw as many random bytes as asked for', () => {
  expect(randomBytes(0)).toHaveLength(0)
  expect(randomBytes(32)).toHaveLength(32)
  expect([...randomBytes(32)]).not.toEqual([...randomBytes(32)])
})

test('Should make ids in the form of a random UUID, each one new', () => {
  const ids = Array.from({ length: 200 }, newId)
  for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(new Set(ids).size).toBe(ids.length)
})

test('Should mark the version and the variant of a UUID whatever is drawn', () => {
  const draw = vi.spyOn(crypto, 'getRandomValues')
  draw.mockImplementation(<T extends ArrayBufferView | null>(bytes: T): T => {
    ;(bytes as unknown as Uint8Array).fill(0xff)
    return bytes
  })
  expect(newId()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff')
  draw.mockImplementation(<T extends ArrayBufferView | null>(bytes: T): T => bytes)
  expect(newId()).toBe('00000000-0000-4000-8000-000000000000')
})
