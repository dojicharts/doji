import { renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { Bar } from '../../shared/types'
import type { ChartHandles } from './useChart'

const primitive = vi.hoisted(() => ({ redraw: vi.fn() }))

vi.mock('./gapsPrimitive', () => ({ createGapsPrimitive: () => primitive }))

const { useOpenGaps } = await import('./useOpenGaps')

const bars: Bar[] = [{ time: '2026-01-02', open: 10, high: 11, low: 9, close: 10, volume: 1 }]
const settings = { visible: true, minPercent: 1 }

const handles = () => {
  const scale = { subscribeVisibleLogicalRangeChange: vi.fn(), unsubscribeVisibleLogicalRangeChange: vi.fn() }
  return { chart: { timeScale: () => scale }, main: { attachPrimitive: vi.fn(), detachPrimitive: vi.fn() }, isAlive: () => true } as unknown as ChartHandles
}

test('Should repaint only when the gaps or their colours change', () => {
  const given = handles()
  const { rerender } = renderHook(
    (now: { bars: Bar[]; up: string }) => useOpenGaps({ handles: given, bars: now.bars, settings, colors: { up: now.up, down: '#f00' } }),
    { initialProps: { bars, up: '#0f0' } },
  )
  primitive.redraw.mockClear()
  rerender({ bars, up: '#0f0' })
  expect(primitive.redraw).not.toHaveBeenCalled()
  rerender({ bars: [...bars], up: '#0f0' })
  expect(primitive.redraw).toHaveBeenCalledTimes(1)
  rerender({ bars: [...bars], up: '#00f' })
  expect(primitive.redraw).toHaveBeenCalledTimes(2)
})

test('Should ask for a repaint when the gaps are switched on, as attaching them does not repaint', () => {
  const given = handles()
  const { rerender } = renderHook(
    (visible: boolean) => useOpenGaps({ handles: given, bars, settings: { ...settings, visible }, colors: { up: '#0f0', down: '#f00' } }),
    { initialProps: false },
  )
  primitive.redraw.mockClear()

  rerender(true)

  expect(primitive.redraw).toHaveBeenCalled()
})
