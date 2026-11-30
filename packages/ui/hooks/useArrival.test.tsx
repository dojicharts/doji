import { act, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { expect, test, vi } from 'vitest'
import type { GoogleStatus } from '../api/client'
import { useArrival } from './useArrival'

const settled = () => act(async () => undefined)

const mount = (arrival: () => Promise<{ email: string | null }>) => {
  const api = { arrival: vi.fn(arrival) }
  const view = renderHook(() => useArrival(api), { wrapper: StrictMode })
  return { ...view, api }
}

test('Should tell who has just signed in, asking once though the effect runs twice', async () => {
  // As doji answers: only the first to ask is told.
  let email: string | null = 'ana@example.com'
  const { result, api, rerender } = mount(async () => {
    const answer = { email }
    email = null
    return answer
  })
  await settled()
  rerender()
  await settled()
  expect(result.current.email).toBe('ana@example.com')
  expect(api.arrival).toHaveBeenCalledTimes(1)
})

test('Should tell of nobody when nobody has just signed in', async () => {
  const { result } = mount(async () => ({ email: null }))
  await settled()
  expect(result.current.email).toBeNull()
})

test('Should say nothing when doji cannot say who signed in', async () => {
  const { result, api } = mount(() => Promise.reject(Object.assign(new Error('not_found'), { code: 'not_found' })))
  await settled()
  expect(api.arrival).toHaveBeenCalledTimes(1)
  expect(result.current.email).toBeNull()
})

test('Should stop telling once dismissed', async () => {
  const { result, rerender } = mount(async () => ({ email: 'ana@example.com' }))
  await settled()
  act(() => result.current.dismiss())
  rerender()
  await settled()
  expect(result.current.email).toBeNull()
})

test('Should stop telling once it learns that nobody is signed in any more', async () => {
  const { result } = mount(async () => ({ email: 'ana@example.com' }))
  await settled()
  act(() => result.current.told({ sync: 'idle' } as GoogleStatus))
  expect(result.current.email).toBe('ana@example.com')
  act(() => result.current.told({ sync: 'signedOut' } as GoogleStatus))
  expect(result.current.email).toBeNull()
})
