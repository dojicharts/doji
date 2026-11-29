import { act, renderHook } from '@testing-library/react'
import type { IChartApi } from 'lightweight-charts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DEFAULT_STATE, type History } from '../../shared/types'
import { themes } from '../theme/tokens'
import { createViewStore } from './savedViews'
import { useChart } from './useChart'

const fake = vi.hoisted(() => ({ create: (): unknown => null }))

vi.mock('lightweight-charts', async (original) => ({ ...(await original<object>()), createChart: () => fake.create() }))

const PANE_HEIGHT = 100

const fakeChart = () => {
  let moved: (param: object) => void = () => undefined
  let drawn = 1
  const panes: { moveTo: () => void; paneIndex: () => number; setStretchFactor: () => void; getHeight: () => number }[] = []
  const paneAt = (index: number) => {
    while (panes.length <= index) {
      const own = panes.length
      panes.push({
        moveTo: () => undefined,
        paneIndex: () => own,
        setStretchFactor: () => undefined,
        getHeight: () => (own < drawn ? PANE_HEIGHT : 0),
      })
    }
    return panes[index]
  }
  paneAt(0)
  const scale = { applyOptions: () => undefined, options: () => ({ autoScale: true }), getVisibleRange: () => null, setVisibleRange: () => undefined }
  const addSeries = (_kind: unknown, _options: unknown, pane = 0) => {
    const own = paneAt(pane)
    return {
      applyOptions: () => undefined,
      setData: () => undefined,
      update: () => undefined,
      createPriceLine: () => undefined,
      attachPrimitive: () => undefined,
      setSeriesOrder: () => undefined,
      priceScale: () => scale,
      getPane: () => own,
    }
  }
  const chart = {
    addSeries,
    panes: () => panes,
    paneSize: (index: number) => {
      if (index >= drawn) throw new Error('Value is undefined')
      return { width: 100, height: PANE_HEIGHT }
    },
    priceScale: () => scale,
    applyOptions: () => undefined,
    removeSeries: () => undefined,
    remove: () => undefined,
    subscribeCrosshairMove: (listener: (param: object) => void) => {
      moved = listener
    },
    unsubscribeCrosshairMove: () => undefined,
    timeScale: () => ({ getVisibleLogicalRange: () => null, setVisibleLogicalRange: () => undefined }),
  }
  return {
    chart: chart as unknown as IChartApi,
    move: () => moved({}),
    draw: () => {
      drawn = panes.length
    },
  }
}

const history: History = {
  info: { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' },
  bars: [
    { time: '2026-11-26', open: 1, high: 2, low: 1, close: 2, volume: 3 },
    { time: '2026-11-27', open: 2, high: 3, low: 2, close: 3, volume: 3 },
  ],
  splits: [],
  fetchedAt: '2026-11-27T20:00:00.000Z',
  stale: false,
}

const indicators = {
  ...DEFAULT_STATE.indicators,
  rsi: { ...DEFAULT_STATE.indicators.rsi, visible: true },
  macd: { ...DEFAULT_STATE.indicators.macd, visible: true },
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

test('Should keep the app on screen when the pointer moves over the chart before its new panes are drawn', () => {
  const { chart, move, draw } = fakeChart()
  fake.create = () => chart
  const container = document.createElement('div')
  const views = createViewStore(null)
  const { result } = renderHook(() => {
    const value = useChart({ history, timeframe: 'D', theme: themes.midnight, settings: DEFAULT_STATE.chart, indicators, views })
    value.containerRef.current = container
    return value
  })
  expect(chart.panes()).toHaveLength(3)
  expect(() => act(() => move())).not.toThrow()
  draw()
  act(() => move())
  expect(result.current.rsiPaneTop).toBe(PANE_HEIGHT + 1)
  expect(result.current.macdPaneTop).toBe((PANE_HEIGHT + 1) * 2)
})
