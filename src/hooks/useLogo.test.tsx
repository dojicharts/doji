import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, test } from 'vitest'
import type { LogoSource } from '../api/client'
import { DojiProvider } from '../api/DojiContext'
import { createHttpClient } from '../api/httpClient'
import { useLogo } from './useLogo'

const setup = (logo: LogoSource, symbol = 'AAPL') => {
  const doji = { ...createHttpClient(), logo }
  const wrapper = ({ children }: { children: ReactNode }) => <DojiProvider value={doji}>{children}</DojiProvider>
  const shown: (string | null)[] = []
  const hook = renderHook(
    (asked: string) => {
      const source = useLogo(asked)
      shown.push(source)
      return source
    },
    { wrapper, initialProps: symbol },
  )
  return { ...hook, shown }
}

// A source of logos that answers only when the test says so.
const held = () => {
  const asked: { symbol: string; give: (source: string | null) => void; fail: () => void }[] = []
  const logo: LogoSource = {
    load: (symbol) =>
      new Promise((resolve, reject) => asked.push({ symbol, give: resolve, fail: () => reject(new Error('no connection')) })),
  }
  return { logo, asked }
}

test('Should give the address of a logo from the first render when doji serves it at one', () => {
  const { shown } = setup({ at: (symbol) => `/logo/${symbol}` })
  expect(shown[0]).toBe('/logo/AAPL')
})

test('Should give nothing while a logo loads, and then the logo', async () => {
  const { logo, asked } = held()
  const { result } = setup(logo)
  expect(result.current).toBeNull()
  await act(async () => asked[0].give('data:image/png;base64,AAAA'))
  expect(result.current).toBe('data:image/png;base64,AAAA')
  expect(asked.map(({ symbol }) => symbol)).toEqual(['AAPL'])
})

test('Should leave aside a logo that arrives for a symbol no longer shown', async () => {
  const { logo, asked } = held()
  const { result, rerender, shown } = setup(logo)
  rerender('KO')
  await act(async () => asked[1].give('data:ko'))
  await act(async () => asked[0].give('data:aapl'))
  expect(result.current).toBe('data:ko')
  expect(shown).not.toContain('data:aapl')
})

test('Should not show the logo of one symbol as that of the next', async () => {
  const { logo, asked } = held()
  const { result, rerender, shown } = setup(logo)
  await act(async () => asked[0].give('data:aapl'))
  shown.length = 0
  rerender('KO')
  expect(result.current).toBeNull()
  expect(shown).not.toContain('data:aapl')
})

test.each([
  ['there is none', (asked: ReturnType<typeof held>['asked']) => asked[0].give(null)],
  ['it cannot be asked for', (asked: ReturnType<typeof held>['asked']) => asked[0].fail()],
])('Should give nothing for a logo when %s', async (_name, answer) => {
  const { logo, asked } = held()
  const { result } = setup(logo)
  await act(async () => answer(asked))
  expect(result.current).toBeNull()
})
