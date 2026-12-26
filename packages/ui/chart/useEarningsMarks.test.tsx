import { renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { Dividend } from '../../shared/types'
import type { ChartHandles } from './useChart'

const primitive = vi.hoisted(() => ({ redraw: vi.fn() }))

vi.mock('./earningsPrimitive', () => ({ createEarningsPrimitive: () => primitive }))

const { useEarningsMarks } = await import('./useEarningsMarks')

const dividends: Dividend[] = [{ date: '2026-01-02', amount: 1 }]
const colors = { past: '#1', next: '#2', background: '#3', text: '#4', beat: '#5', miss: '#6' }

const handles = () => {
  const scale = { subscribeVisibleLogicalRangeChange: vi.fn(), unsubscribeVisibleLogicalRangeChange: vi.fn() }
  return { chart: { timeScale: () => scale }, main: { attachPrimitive: vi.fn(), detachPrimitive: vi.fn() }, isAlive: () => true } as unknown as ChartHandles
}

test('Should repaint only when the chart, its marks or their colours change', () => {
  const given = handles()
  const { rerender } = renderHook(
    (now: { handles: ChartHandles; dividends: Dividend[]; beat: string }) =>
      useEarningsMarks({ handles: now.handles, earnings: null, dividends: now.dividends, colors: { ...colors, beat: now.beat } }),
    { initialProps: { handles: given, dividends, beat: '#5' } },
  )
  primitive.redraw.mockClear()
  rerender({ handles: given, dividends, beat: '#5' })
  expect(primitive.redraw).not.toHaveBeenCalled()
  rerender({ handles: given, dividends: [...dividends], beat: '#5' })
  expect(primitive.redraw).toHaveBeenCalledTimes(1)
  rerender({ handles: given, dividends: [...dividends], beat: '#7' })
  expect(primitive.redraw).toHaveBeenCalledTimes(2)
  // New handles carry the new places of the bars.
  rerender({ handles: { ...given }, dividends: [...dividends], beat: '#7' })
  expect(primitive.redraw).toHaveBeenCalledTimes(3)
})

test('Should ask for a repaint once the marks are attached, as attaching them does not repaint', () => {
  primitive.redraw.mockClear()

  renderHook(() => useEarningsMarks({ handles: handles(), earnings: null, dividends, colors }))

  expect(primitive.redraw).toHaveBeenCalled()
})
