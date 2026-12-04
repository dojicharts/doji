import { act, renderHook } from '@testing-library/react'
import type { IChartApi } from 'lightweight-charts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Language } from '../../shared/i18n/languages'
import { DEFAULT_STATE, type History } from '../../shared/types'
import { LanguageProvider } from '../i18n/LanguageContext'
import { themes } from '../theme/tokens'
import { createViewStore } from './savedViews'
import { useChart } from './useChart'

const fake = vi.hoisted(() => ({ create: (): unknown => null }))

vi.mock('lightweight-charts', async (original) => ({ ...(await original<object>()), createChart: () => fake.create() }))

const PANE_HEIGHT = 100

const fakeChart = () => {
  let moved: (param: object) => void = () => undefined
  let drawn = 1
  let heights: number[] = []
  const applied: object[] = []
  const panes: {
    moveTo: () => void
    paneIndex: () => number
    setStretchFactor: () => void
    getHeight: () => number
    getHTMLElement: () => HTMLElement
  }[] = []
  const paneAt = (index: number) => {
    while (panes.length <= index) {
      const own = panes.length
      const element = document.createElement('div')
      panes.push({
        moveTo: () => undefined,
        paneIndex: () => own,
        setStretchFactor: () => undefined,
        getHeight: () => (own < drawn ? (heights[own] ?? PANE_HEIGHT) : 0),
        getHTMLElement: () => element,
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
    applyOptions: (options: object) => {
      applied.push(options)
    },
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
    applied,
    move: () => moved({}),
    draw: () => {
      drawn = panes.length
    },
    resize: (next: number[]) => {
      heights = next
    },
    element: (index: number) => panes[index].getHTMLElement(),
  }
}

type Watcher = { callback: () => void; targets: Set<Element> }

const watchers: Watcher[] = []
const observed = new Map<Element, number>()
let frames: FrameRequestCallback[] = []

const resized = (element: Element) => {
  act(() => {
    watchers.filter((watcher) => watcher.targets.has(element)).forEach((watcher) => watcher.callback())
  })
}

const flushFrames = () => {
  act(() => {
    const queued = frames
    frames = []
    queued.forEach((frame) => frame(0))
  })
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
  watchers.length = 0
  observed.clear()
  frames = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      watcher: Watcher
      constructor(callback: () => void) {
        this.watcher = { callback, targets: new Set() }
        watchers.push(this.watcher)
      }
      observe(element: Element) {
        observed.set(element, (observed.get(element) ?? 0) + 1)
        this.watcher.targets.add(element)
      }
      unobserve(element: Element) {
        this.watcher.targets.delete(element)
      }
      disconnect() {
        this.watcher.targets.clear()
      }
    },
  )
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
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

test('Should move the RSI and MACD legends with their panes as the line between two panes is dragged', () => {
  const { chart, draw, resize, element } = fakeChart()
  fake.create = () => chart
  const container = document.createElement('div')
  const views = createViewStore(null)
  const { result } = renderHook(() => {
    const value = useChart({ history, timeframe: 'D', theme: themes.midnight, settings: DEFAULT_STATE.chart, indicators, views })
    value.containerRef.current = container
    return value
  })
  draw()
  flushFrames()
  expect(result.current.rsiPaneTop).toBe(PANE_HEIGHT + 1)
  expect(result.current.macdPaneTop).toBe((PANE_HEIGHT + 1) * 2)
  resize([160, 40, 100])
  resized(element(0))
  expect(result.current.rsiPaneTop).toBe(161)
  expect(result.current.macdPaneTop).toBe(202)
  resize([160, 70, 70])
  resized(element(2))
  expect(result.current.macdPaneTop).toBe(232)
  flushFrames()
  resized(element(1))
  expect([0, 1, 2].map((index) => observed.get(element(index)))).toEqual([1, 1, 1])
})

test('Should give the time axis the locale of the language and change it with the language', () => {
  const { chart, applied } = fakeChart()
  fake.create = () => chart
  const container = document.createElement('div')
  const views = createViewStore(null)
  let language: Language = 'en'
  const { rerender } = renderHook(
    () => {
      const value = useChart({ history, timeframe: 'D', theme: themes.midnight, settings: DEFAULT_STATE.chart, indicators, views })
      value.containerRef.current = container
      return value
    },
    { wrapper: ({ children }) => <LanguageProvider language={language}>{children}</LanguageProvider> },
  )
  const locales = () => applied.map((options) => (options as { localization?: { locale: string } }).localization?.locale)
  expect(locales().at(-1)).toBe('en-US')
  language = 'es'
  rerender()
  expect(locales().at(-1)).toBe('es-ES')
})
