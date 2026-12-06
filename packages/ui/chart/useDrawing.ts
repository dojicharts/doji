import type { Logical } from 'lightweight-charts'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Translate } from '../../shared/i18n/translate'
import type { Drawing, DrawingKind, LineLook, PaneId, Timeframe } from '../../shared/types'
import { kindOf, withLook } from '../domain/lineLooks'
import { newId } from '../domain/newId'
import { isTyping } from '../domain/typing'
import type { Tool } from '../state/appReducer'
import {
  type CursorKind,
  type Draft,
  type PaneGeometry,
  createDrawingController,
  isLineVisible,
} from './drawingController'
import { DRAFT_ID, type ShapeView, type Tones, draftDrawing, viewOf } from './drawingViews'
import { type DrawingsPrimitive, type MeasureView, createDrawingsPrimitive } from './drawingsPrimitive'
import { type Measure, measureLines, readMeasure } from './measure'
import { createPaneGeometry } from './paneGeometry'
import { type PaneBox, createPointerSession } from './pointerSession'
import { createSelectionStore } from './selectionBox'
import { type Box, clipTo } from './toolbarSpot'
import type { ChartHandles } from './useChart'

type UseDrawingArgs = {
  handles: ChartHandles | null
  symbol: string
  lines: Drawing[]
  timeframe: Timeframe
  rsiVisible: boolean
  tool: Tool
  onToolDone: () => void
  onLinesChange: (lines: Drawing[]) => void
  onVerticalDrag: (pane: PaneId) => void
  defaultColor: string
  looks: Partial<Record<DrawingKind, LineLook>>
  measureColors: { up: string; down: string }
  tones: Tones
  levels: number[]
  levelLook: LineLook
  handleFill: string
  priceBasis: string
  t: Translate
  locked?: boolean
}

const PANES: PaneId[] = ['price', 'rsi']
const DEFAULT_WIDTH = 2

const notNull = <T>(value: T | null): value is T => value !== null

// The box that holds a drawing, from its handles or, if it has none, from its segments.
const boxOf = (view: ShapeView, pane: Box): Box | null => {
  const points = view.handles.length > 0 ? view.handles.map((handle) => handle.at) : view.segments.flat()
  if (points.length === 0) return null
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y + pane.top)
  const box = {
    left: Math.round(Math.min(...xs)),
    top: Math.round(Math.min(...ys)),
    right: Math.round(Math.max(...xs)),
    bottom: Math.round(Math.max(...ys)),
  }
  return clipTo(box, pane)
}

export const useDrawing = (args: UseDrawingArgs) => {
  const { handles, symbol, lines, timeframe, rsiVisible, tool, onLinesChange, handleFill, locked, t } = args
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const latest = useRef(args)
  const draftRef = useRef<Draft | null>(null)
  const measureRef = useRef<Measure | null>(null)
  const selectedRef = useRef<string | null>(null)
  const [selection] = useState(createSelectionStore)
  const primitivesRef = useRef<DrawingsPrimitive[]>([])
  const container = handles?.container ?? null
  const main = handles?.main ?? null
  const rsi = handles?.rsi ?? null

  const [tools] = useState(() => {
    const lookFor = (kind: DrawingKind): LineLook =>
      latest.current.looks[kind] ?? { color: latest.current.defaultColor, width: DEFAULT_WIDTH }

    const redraw = () => primitivesRef.current.forEach((primitive) => primitive.redraw())

    const seriesFor = (pane: PaneId) => (pane === 'price' ? latest.current.handles?.main : latest.current.handles?.rsi) ?? null

    const geometryFor = (pane: PaneId): PaneGeometry | null => {
      const current = latest.current.handles
      const series = seriesFor(pane)
      if (!current || !series) return null
      const timeScale = current.chart.timeScale()
      return createPaneGeometry({
        logicalToCoordinate: (index) => timeScale.logicalToCoordinate(index as Logical),
        valueToCoordinate: (value) => series.priceToCoordinate(value),
        coordinateToValue: (y) => series.coordinateToPrice(y),
        width: timeScale.width(),
        timeIndex: current.timeIndex,
      })
    }

    // Where a pane is on the chart: the part of a drawing outside it is out of sight.
    const paneBox = (pane: PaneId): Box => {
      const current = latest.current.handles
      const rect = current?.chart.panes()[PANES.indexOf(pane)]?.getHTMLElement()?.getBoundingClientRect()
      if (!current || !rect) return { left: 0, top: 0, right: Infinity, bottom: Infinity }
      const top = pane === 'price' ? 0 : rect.top - current.container.getBoundingClientRect().top
      return { left: 0, top, right: current.chart.timeScale().width(), bottom: top + rect.height }
    }

    const viewsFor = (pane: PaneId): ShapeView[] => {
      const geometry = geometryFor(pane)
      if (!geometry) return []
      const current = latest.current
      const draft = draftRef.current
      const saved = current.lines.filter(
        (line) => line.pane === pane && isLineVisible(line, current.timeframe, current.rsiVisible),
      )
      const style = { timeframe: current.timeframe, color: current.defaultColor, width: DEFAULT_WIDTH, pricedAt: current.priceBasis }
      const drafted = draft && draft.pane === pane ? [draftDrawing(draft, style)].map((shape) => withLook(shape, lookFor(kindOf(shape)))) : []
      const views = [...saved, ...drafted].map((drawing) => ({
        id: drawing.id,
        view: viewOf(drawing, geometry, drawing.id === selectedRef.current || drawing.id === DRAFT_ID, current.t, current.symbol, current.tones),
      }))
      // Only the pane that holds the selected line says where it is; the other leaves it as it is.
      if (saved.some((line) => line.id === selectedRef.current)) {
        const picked = views.find((entry) => entry.id === selectedRef.current)?.view ?? null
        selection.set(picked ? boxOf(picked, paneBox(pane)) : null)
      }
      return views.map((entry) => entry.view).filter(notNull)
    }

    const measureFor = (pane: PaneId): MeasureView | null => {
      const current = latest.current
      const measuring = measureRef.current
      const geometry = measuring && measuring.pane === pane ? geometryFor(pane) : null
      const from = measuring && geometry ? geometry.toXY(measuring.p1) : null
      const to = measuring && geometry ? geometry.toXY(measuring.p2) : null
      const timeIndex = current.handles?.timeIndex
      if (!measuring || !from || !to || !timeIndex) return null
      const bars = timeIndex.dateToIndex(measuring.p2.date) - timeIndex.dateToIndex(measuring.p1.date)
      const reading = readMeasure(measuring.p1, measuring.p2, bars)
      const color = reading.change >= 0 ? current.measureColors.up : current.measureColors.down
      return { from, to, color, lines: measureLines(reading, current.symbol, current.t) }
    }

    const measure = (pane: PaneId): PaneBox | null => {
      const current = latest.current.handles
      if (!current || !seriesFor(pane)) return null
      const rect = current.chart.panes()[PANES.indexOf(pane)]?.getHTMLElement()?.getBoundingClientRect()
      if (!rect) return null
      return { left: rect.left, top: rect.top, width: current.chart.timeScale().width(), height: rect.height }
    }

    const controller = createDrawingController({
      getLines: () => latest.current.lines,
      getTimeframe: () => latest.current.timeframe,
      isRsiVisible: () => latest.current.rsiVisible,
      geometry: geometryFor,
      onLinesChange: (next) => {
        latest.current = { ...latest.current, lines: next }
        latest.current.onLinesChange(next)
        redraw()
      },
      onSelect: (id) => {
        selectedRef.current = id
        selection.set(null)
        setSelectedId(id)
        redraw()
      },
      onDraft: (draft) => {
        draftRef.current = draft
        redraw()
      },
      onMeasure: (next) => {
        measureRef.current = next
        redraw()
      },
      onToolDone: () => latest.current.onToolDone(),
      newId,
      priceBasis: () => latest.current.priceBasis,
      newNoteText: () => latest.current.t('chart.newNote'),
      lookFor,
      levels: () => latest.current.levels,
      levelLook: () => latest.current.levelLook,
      isLocked: () => latest.current.locked === true,
    })

    return { controller, redraw, viewsFor, measureFor, measure }
  })

  useEffect(() => {
    latest.current = args
  })

  useEffect(() => {
    tools.controller.setTool(tool)
  }, [tools, tool])

  useEffect(() => {
    tools.controller.setTool(latest.current.tool)
    tools.controller.select(null)
    tools.controller.clearMeasure()
  }, [tools, symbol])

  useEffect(() => {
    if (!main) return undefined
    const fill = () => latest.current.handleFill
    const attachments = [
      { series: main, primitive: createDrawingsPrimitive(() => tools.viewsFor('price'), fill, () => tools.measureFor('price')) },
      ...(rsi ? [{ series: rsi, primitive: createDrawingsPrimitive(() => tools.viewsFor('rsi'), fill) }] : []),
    ]
    attachments.forEach(({ series, primitive }) => series.attachPrimitive(primitive))
    primitivesRef.current = attachments.map(({ primitive }) => primitive)
    return () => {
      primitivesRef.current = []
      if (!handles?.isAlive()) return
      attachments.forEach(({ series, primitive }) => {
        try {
          series.detachPrimitive(primitive)
        } catch {
          return
        }
      })
    }
  }, [tools, main, rsi])

  useEffect(() => {
    tools.controller.syncVisibility()
  }, [tools, lines, timeframe, rsiVisible])

  useEffect(() => {
    tools.redraw()
  }, [tools, lines, timeframe, rsiVisible, handleFill, handles, selectedId, t])

  useEffect(() => {
    if (locked) tools.controller.select(null)
  }, [tools, locked])

  useEffect(() => {
    if (!container) return undefined
    const session = createPointerSession({
      controller: tools.controller,
      panes: PANES,
      measure: tools.measure,
      isInside: (target) => target instanceof Node && container.contains(target),
      setCursor: (cursor: CursorKind) => {
        if (cursor === 'default') delete container.dataset.cursor
        else container.dataset.cursor = cursor
      },
      onVerticalDrag: (pane) => latest.current.onVerticalDrag(pane),
    })

    const handleKey = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return
      if (event.key === 'Escape') tools.controller.key('Escape')
      if (event.key === 'Delete' || event.key === 'Backspace') tools.controller.key('Delete')
    }

    const handleElsewhere = (event: PointerEvent) => {
      const target = event.target
      const other = target instanceof Element ? target.closest('[data-chart]') : null
      if (other && other !== container) tools.controller.select(null)
    }

    container.dataset.chart = ''
    window.addEventListener('pointerdown', handleElsewhere, true)
    container.addEventListener('pointerdown', session.down, true)
    container.addEventListener('mousedown', session.mouseDown, true)
    window.addEventListener('pointermove', session.move)
    window.addEventListener('pointerup', session.up)
    window.addEventListener('pointercancel', session.cancel)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('pointerdown', handleElsewhere, true)
      delete container.dataset.chart
      container.removeEventListener('pointerdown', session.down, true)
      container.removeEventListener('mousedown', session.mouseDown, true)
      window.removeEventListener('pointermove', session.move)
      window.removeEventListener('pointerup', session.up)
      window.removeEventListener('pointercancel', session.cancel)
      window.removeEventListener('keydown', handleKey)
      delete container.dataset.cursor
    }
  }, [tools, container])

  const selectedLine =
    lines.find((line) => line.id === selectedId && isLineVisible(line, timeframe, rsiVisible)) ?? null

  const updateLine = useCallback(
    (updated: Drawing) => onLinesChange(lines.map((line) => (line.id === updated.id ? updated : line))),
    [lines, onLinesChange],
  )

  const deleteSelected = useCallback(() => tools.controller.key('Delete'), [tools])

  const selectedBox = useSyncExternalStore(selection.subscribe, selection.get)

  return { selectedLine, selectedBox: selectedLine ? selectedBox : null, updateLine, deleteSelected }
}
