import { act, renderHook } from '@testing-library/react'
import type { IChartApi } from 'lightweight-charts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Language } from '../../shared/i18n/languages'
import { DEFAULT_STATE, type History } from '../../shared/types'
import { LanguageProvider } from '../i18n/LanguageContext'
import { themes } from '../theme/tokens'
import { keepHistory } from '../domain/keepHistory'
import type { LivePrice } from '../domain/liveBar'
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
  type Created = { options: unknown; pane: number; applyOptions: ReturnType<typeof vi.fn>; setData: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> }
  const created: Created[] = []
  const addSeries = (_kind: unknown, options: unknown, pane = 0) => {
    const own = paneAt(pane)
    const [applyOptions, setData, update] = [vi.fn(), vi.fn(), vi.fn()]
    created.push({ options, pane, applyOptions, setData, update })
    return {
      applyOptions,
      setData,
      update,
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
    created,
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

const hook = (given: typeof indicators) => {
  const rig = fakeChart()
  fake.create = () => rig.chart
  const container = document.createElement('div')
  const views = createViewStore(null)
  renderHook(() => {
    const value = useChart({ history, timeframe: 'D', theme: themes.midnight, settings: DEFAULT_STATE.chart, indicators: given, views })
    value.containerRef.current = container
    return value
  })
  return rig
}

const lastVisible = (series: { applyOptions: ReturnType<typeof vi.fn> }): boolean | undefined =>
  series.applyOptions.mock.calls
    .map(([options]) => (options as { visible?: boolean }).visible)
    .filter((visible) => visible !== undefined)
    .at(-1)

test('Should hide a hidden average and the RSI series while keeping the RSI pane', () => {
  const average = { id: 'a', length: 20, color: '#FF9800', width: 1, hidden: true as const }
  const shown = { id: 'b', length: 50, color: '#2962FF', width: 1 }
  const { chart, created } = hook({
    ...indicators,
    sma: [average, shown],
    rsi: { ...indicators.rsi, hidden: true },
    macd: { ...indicators.macd, visible: false },
  })
  expect(chart.panes()).toHaveLength(2)
  const lines = created.filter(({ pane }) => pane === 0)
  const bySize = (hidden: boolean) =>
    lines.filter((series) => (series.options as { visible?: boolean }).visible === !hidden && 'lineWidth' in (series.options as object))
  expect(bySize(true)).toHaveLength(1)
  expect(bySize(false)).toHaveLength(1)
  const inRsiPane = created.filter(({ pane }) => pane === 1)
  expect(inRsiPane.length).toBeGreaterThanOrEqual(2)
  inRsiPane.forEach((series) => expect(lastVisible(series)).toBe(false))
})

test('Should show again what is no longer hidden and hide the volume, the bands and the MACD each on its own', () => {
  const all = {
    ...indicators,
    volume: { ...indicators.volume, hidden: true },
    bollinger: { ...indicators.bollinger, visible: true, hidden: true },
    macd: { ...indicators.macd, visible: true, hidden: false },
  }
  const { created } = hook(all)
  const hidden = created.filter((series) => lastVisible(series) === false)
  const visible = created.filter((series) => lastVisible(series) === true)
  // The volume, its average is off; the three bands.
  expect(hidden).toHaveLength(4)
  // The RSI and its average and the three of the MACD.
  expect(visible.length).toBeGreaterThanOrEqual(5)
})

test('Should give the series their data again only when the bars change, and a live price only as its last point', () => {
  const { chart, created } = fakeChart()
  fake.create = () => chart
  const container = document.createElement('div')
  const views = createViewStore(null)
  const { rerender } = renderHook(
    (given: { history: History; live: LivePrice | null }) => {
      const value = useChart({ ...given, timeframe: 'D', theme: themes.midnight, settings: DEFAULT_STATE.chart, indicators, views })
      value.containerRef.current = container
      return value
    },
    { initialProps: { history, live: null as LivePrice | null } },
  )
  const times = () => created.reduce((sum, series) => sum + series.setData.mock.calls.length, 0)
  const first = times()

  const same = keepHistory(history, { ...history, bars: history.bars.map((bar) => ({ ...bar })), fetchedAt: '2026-11-27T20:00:15.000Z' })
  rerender({ history: same, live: null })
  expect(times()).toBe(first)

  const live = { symbol: 'AAPL', price: 2.5, time: Date.parse('2026-11-27T20:00:20.000Z'), day: '2026-11-27', volume: null }
  rerender({ history: same, live })
  expect(times()).toBe(first)
  expect(created.map((series) => series.update.mock.calls.at(-1)?.[0])).toContainEqual({ time: '2026-11-27', open: 2, high: 3, low: 2, close: 2.5 })

  rerender({ history: { ...same, bars: [...same.bars, { time: '2026-11-30', open: 3, high: 4, low: 3, close: 4, volume: 3 }] }, live })
  expect(times()).toBeGreaterThan(first)
})
