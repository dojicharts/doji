import { renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { Bar } from '../../shared/types'
import type { ChartHandles } from './useChart'

const primitive = vi.hoisted(() => ({ redraw: vi.fn() }))

vi.mock('./volumeProfilePrimitive', () => ({ createVolumeProfilePrimitive: () => primitive }))

const { useVolumeProfile } = await import('./useVolumeProfile')

const bars: Bar[] = [{ time: '2026-01-02', open: 10, high: 11, low: 9, close: 10, volume: 1 }]

const handles = () => {
  const scale = { subscribeVisibleLogicalRangeChange: vi.fn(), unsubscribeVisibleLogicalRangeChange: vi.fn() }
  return { chart: { timeScale: () => scale }, main: { attachPrimitive: vi.fn(), detachPrimitive: vi.fn() }, isAlive: () => true } as unknown as ChartHandles
}

test('Should repaint only when the bars, the rows or the colours change', () => {
  const given = handles()
  const { rerender } = renderHook(
    (now: { bars: Bar[]; rows: number; poc: string }) =>
      useVolumeProfile({ handles: given, bars: now.bars, settings: { visible: true, rows: now.rows }, colors: { up: '#0f0', down: '#f00', poc: now.poc } }),
    { initialProps: { bars, rows: 24, poc: '#fff' } },
  )
  primitive.redraw.mockClear()
  rerender({ bars, rows: 24, poc: '#fff' })
  expect(primitive.redraw).not.toHaveBeenCalled()
  rerender({ bars: [...bars], rows: 24, poc: '#fff' })
  expect(primitive.redraw).toHaveBeenCalledTimes(1)
  rerender({ bars: [...bars], rows: 30, poc: '#fff' })
  expect(primitive.redraw).toHaveBeenCalledTimes(2)
  rerender({ bars: [...bars], rows: 30, poc: '#000' })
  expect(primitive.redraw).toHaveBeenCalledTimes(3)
})

test('Should ask for a repaint when the profile is switched on, as attaching it does not repaint', () => {
  const given = handles()
  const colors = { up: '#0f0', down: '#f00', poc: '#fff' }
  const { rerender } = renderHook(
    (visible: boolean) => useVolumeProfile({ handles: given, bars, settings: { visible, rows: 24 }, colors }),
    { initialProps: false },
  )
  primitive.redraw.mockClear()

  rerender(true)

  expect(primitive.redraw).toHaveBeenCalled()
})
