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

test('Should work the levels out and repaint them only when the bars or the colour change', () => {
  const given = handles()
  const { rerender } = renderHook(
    (now: { history: History; color: string }) => useLevels({ handles: given, history: now.history, settings, lines, color: now.color }),
    { initialProps: { history, color: '#fff' } },
  )
  primitive.redraw.mockClear()
  computed.mockClear()

  rerender({ history: { ...history, fetchedAt: '2026-01-02T20:00:15.000Z' }, color: '#fff' })
  expect(computed).not.toHaveBeenCalled()
  expect(primitive.redraw).not.toHaveBeenCalled()

  const next = { ...history, bars: [...history.bars] }
  rerender({ history: next, color: '#fff' })
  expect(computed).toHaveBeenCalledTimes(1)
  expect(primitive.redraw).toHaveBeenCalledTimes(1)

  rerender({ history: next, color: '#000' })
  expect(primitive.redraw).toHaveBeenCalledTimes(2)
})

test('Should ask for a repaint when the levels are switched on, as attaching them does not repaint', () => {
  const given = handles()
  const { rerender } = renderHook(
    (visible: boolean) => useLevels({ handles: given, history, settings: { ...settings, visible }, lines, color: '#fff' }),
    { initialProps: false },
  )
  primitive.redraw.mockClear()

  rerender(true)

  expect(primitive.redraw).toHaveBeenCalled()
})
