import { renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { Bar } from '../../shared/types'
import type { PaintedSegment } from './segmentsPrimitive'
import type { ChartHandles } from './useChart'

const painted = vi.hoisted(() => ({ sources: [] as { segments: () => PaintedSegment[] }[], redraw: vi.fn() }))

vi.mock('./segmentsPrimitive', () => ({
  createSegmentsPrimitive: (source: { segments: () => PaintedSegment[] }) => {
    painted.sources.push(source)
    return { redraw: painted.redraw }
  },
}))

vi.mock('../domain/divergences', () => ({
  findDivergences: () => [{ kind: 'bullish', from: 1, to: 5, priceFrom: 10, priceTo: 9, rsiFrom: 30, rsiTo: 35 }],
}))

const { useDivergences } = await import('./useDivergences')

const bars: Bar[] = Array.from({ length: 30 }, (_, index) => ({
  time: `2026-01-${String(index + 1).padStart(2, '0')}`,
  open: 10,
  high: 11,
  low: 9,
  close: 10,
  volume: 1,
}))

const fakeSeries = (visible: boolean) => ({
  attachPrimitive: vi.fn(),
  detachPrimitive: vi.fn(),
  priceToCoordinate: (price: number) => price,
  options: () => ({ visible }),
})

const handlesWith = (rsiVisible: boolean) => {
  const scale = { logicalToCoordinate: (index: number) => index * 10, subscribeVisibleLogicalRangeChange: vi.fn(), unsubscribeVisibleLogicalRangeChange: vi.fn() }
  return {
    chart: { timeScale: () => scale },
    main: fakeSeries(true),
    rsi: fakeSeries(rsiVisible),
    isAlive: () => true,
  } as unknown as ChartHandles
}

const draw = (rsiVisible: boolean) => {
  painted.sources.length = 0
  renderHook(() =>
    useDivergences({ handles: handlesWith(rsiVisible), bars, visible: true, rsiLength: 14, colors: { up: '#0f0', down: '#f00' } }),
  )
  const [price, rsi] = painted.sources
  return { price: price.segments(), rsi: rsi.segments() }
}

test('Should draw the divergences on the price and on the RSI', () => {
  const { price, rsi } = draw(true)
  expect(price).toHaveLength(1)
  expect(rsi).toHaveLength(1)
})

test('Should draw nothing in the pane of the RSI while the RSI is hidden', () => {
  const { price, rsi } = draw(false)
  expect(price).toHaveLength(1)
  expect(rsi).toEqual([])
})

test('Should repaint only when the divergences or their colours change', () => {
  const handles = handlesWith(true)
  const { rerender } = renderHook(
    (given: { bars: Bar[]; up: string }) =>
      useDivergences({ handles, bars: given.bars, visible: true, rsiLength: 14, colors: { up: given.up, down: '#f00' } }),
    { initialProps: { bars, up: '#0f0' } },
  )
  painted.redraw.mockClear()
  rerender({ bars, up: '#0f0' })
  expect(painted.redraw).not.toHaveBeenCalled()
  rerender({ bars: [...bars], up: '#0f0' })
  expect(painted.redraw).toHaveBeenCalledTimes(2)
  rerender({ bars: [...bars], up: '#00f' })
  expect(painted.redraw).toHaveBeenCalledTimes(4)
})

test('Should ask for a repaint when the divergences are switched on, as attaching them does not repaint', () => {
  const handles = handlesWith(true)
  const { rerender } = renderHook(
    (visible: boolean) => useDivergences({ handles, bars, visible, rsiLength: 14, colors: { up: '#0f0', down: '#f00' } }),
    { initialProps: false },
  )
  painted.redraw.mockClear()

  rerender(true)

  expect(painted.redraw).toHaveBeenCalledTimes(2)
})
