import { renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { Drawing, History } from '../../shared/types'
import type { ChartHandles } from './useChart'

const primitive = vi.hoisted(() => ({ redraw: vi.fn() }))
const computed = vi.hoisted(() => vi.fn(() => ({ resistances: [{ price: 12 }], supports: [{ price: 8 }], tolerance: 0.1 })))

vi.mock('./levelsPrimitive', async (original) => ({ ...(await original<object>()), createLevelsPrimitive: () => primitive }))
vi.mock('../../shared/levels', () => ({ supportsAndResistances: computed }))

const { useLevels } = await import('./useLevels')

const history: History = {
  info: { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' },
  bars: [{ time: '2026-01-02', open: 10, high: 11, low: 9, close: 10, volume: 1 }],
  splits: [],
  fetchedAt: '2026-01-02T20:00:00.000Z',
  stale: false,
}

const settings = { visible: true, perSide: 3 }
const lines: Drawing[] = []
const handles = () => ({ main: { attachPrimitive: vi.fn(), detachPrimitive: vi.fn() }, isAlive: () => true }) as unknown as ChartHandles

test('Should work the levels out again only when the bars change', () => {
  const given = handles()
  const { rerender } = renderHook((now: History) => useLevels({ handles: given, history: now, settings, lines, color: '#fff' }), {
    initialProps: history,
  })
  computed.mockClear()

  rerender({ ...history, fetchedAt: '2026-01-02T20:00:15.000Z' })
  expect(computed).not.toHaveBeenCalled()

  rerender({ ...history, bars: [...history.bars] })
  expect(computed).toHaveBeenCalledTimes(1)
})
