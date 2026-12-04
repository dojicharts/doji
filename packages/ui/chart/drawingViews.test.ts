import { expect, test } from 'vitest'
import { translator } from '../../shared/i18n/translate'
import type { Drawing } from '../../shared/types'
import type { ShapeGeometry } from './drawingShapes'
import { draftDrawing, viewOf } from './drawingViews'

const t = translator('en')

const geometry: ShapeGeometry = {
  toPoint: ({ x, y }) => ({ date: `d${Math.round(x)}`, value: y }),
  toXY: (point) => ({ x: Number(point.date.slice(1)), y: point.value }),
  toY: (value) => value,
  width: 500,
}

const base = { id: 'a', pane: 'price' as const, timeframe: 'D' as const, color: '#F23645', width: 3, pricedAt: '2020-01-01' }

const hline: Drawing = { ...base, kind: 'hline', value: 120.5 }
const trend: Drawing = { ...base, p1: { date: 'd100', value: 50 }, p2: { date: 'd200', value: 80 }, extendRight: false }

test('Should paint a drawing with its own colour and width and say whether it is selected', () => {
  expect(viewOf(trend, geometry, true, t)).toMatchObject({ color: '#F23645', width: 3, selected: true, label: null })
  expect(viewOf(trend, geometry, false, t)?.selected).toBe(false)
  expect(viewOf(trend, geometry, false, t)?.segments).toEqual([[{ x: 100, y: 50 }, { x: 200, y: 80 }]])
})

test('Should label a horizontal line with its level on the price axis', () => {
  expect(viewOf(hline, geometry, false, t)?.label).toEqual({ y: 120.5, text: '120.50' })
})

test('Should paint a drawing solid and fully opaque unless it says otherwise', () => {
  expect(viewOf(trend, geometry, false, t)).toMatchObject({ lineStyle: 'solid', opacity: 1 })
  expect(viewOf({ ...trend, lineStyle: 'dashed', opacity: 0.5 }, geometry, false, t)).toMatchObject({ lineStyle: 'dashed', opacity: 0.5 })
})

test('Should leave the price axis alone for a horizontal line that hides its price', () => {
  expect(viewOf({ ...hline, hidePrice: true } as Drawing, geometry, false, t)?.label).toBeNull()
})

test('Should write the text of a horizontal line above it at the right, clear of its alert mark', () => {
  expect(viewOf({ ...hline, text: 'R1' } as Drawing, geometry, false, t)?.text).toEqual({ x: 492, y: 115.5, value: 'R1', align: 'right' })
  expect(viewOf({ ...hline, text: 'R1', alert: true } as Drawing, geometry, false, t)?.text).toEqual({
    x: 468,
    y: 115.5,
    value: 'R1',
    align: 'right',
  })
})

test('Should write the text of a trend line above its middle and nothing for a line without text', () => {
  expect(viewOf({ ...trend, text: 'Tendencia' } as Drawing, geometry, false, t)?.text).toEqual({
    x: 150,
    y: 60,
    value: 'Tendencia',
    align: 'center',
  })
  expect(viewOf(trend, geometry, false, t)?.text).toBeNull()
})

test('Should paint nothing where the pane cannot place the drawing', () => {
  expect(viewOf(hline, { ...geometry, toY: () => null }, false, t)).toBeNull()
})

test('Should turn what is being drawn into a drawing of its kind with the default style', () => {
  const style = { timeframe: 'W' as const, color: '#2962FF', width: 2, pricedAt: '2020-08-31' }
  const p1 = { date: 'd10', value: 10 }
  const p2 = { date: 'd30', value: 20 }
  expect(draftDrawing({ pane: 'price', p1, p2 }, style)).toEqual({
    id: 'draft',
    pane: 'price',
    timeframe: 'W',
    color: '#2962FF',
    width: 2,
    pricedAt: '2020-08-31',
    p1,
    p2,
    extendRight: false,
  })
  expect(draftDrawing({ pane: 'rsi', kind: 'rect', p1, p2 }, style)).toMatchObject({ kind: 'rect', pane: 'rsi', p1, p2 })
  expect(draftDrawing({ pane: 'price', kind: 'channel', p1, p2, offset: 7 }, style)).toMatchObject({ kind: 'channel', offset: 7 })
})

test('Should mark an armed horizontal line near the right edge of the pane', () => {
  expect(viewOf({ ...hline, alert: true }, geometry, false, t)?.alert).toEqual({ x: 486, y: 120.5 })
  expect(viewOf(hline, geometry, false, t)?.alert).toBeNull()
})

test('Should mark an armed trend line at its right-most end', () => {
  expect(viewOf({ ...trend, alert: true }, geometry, false, t)?.alert).toEqual({ x: 200, y: 80 })
  expect(viewOf(trend, geometry, false, t)?.alert).toBeNull()
})

test('Should label a horizontal line of a forex pair with the decimals of forex', () => {
  expect(viewOf({ ...hline, value: 1.096731 }, geometry, false, t, 'EURUSD=X')?.label?.text).toBe('1.0967')
})

const position: Drawing = {
  ...base,
  kind: 'position',
  side: 'long',
  p1: { date: 'd100', value: 100 },
  p2: { date: 'd200', value: 100 },
  stop: 95,
  target: 115,
  account: 10000,
  riskPercent: 1,
}

const tones = { profit: '#3CC68A', loss: '#F25C69' }

test('Should paint the zones of a position in the colours of gain and loss', () => {
  const view = viewOf(position, geometry, false, t, 'KO', tones)
  expect(view?.zones.map((zone) => zone.color)).toEqual(['#3CC68A', '#F25C69'])
  expect(view?.zones[0].points).toEqual([{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 115 }, { x: 100, y: 115 }])
})

test('Should label a position with its target, its stop, its reward to risk and the shares to buy', () => {
  expect(viewOf(position, geometry, false, t, 'KO', tones)?.badges).toEqual([
    { x: 150, y: 107.5, color: '#3CC68A', lines: ['Target 115.00 (+15.00%)', 'R:R 3.00'] },
    { x: 150, y: 97.5, color: '#F25C69', lines: ['Stop 95.00 (−5.00%)', '20 shares · risk 100.00'] },
  ])
})

test('Should label a position in Spanish with the singular of one share', () => {
  const view = viewOf({ ...position, account: 100, riskPercent: 5 }, geometry, false, translator('es'), 'KO', tones)
  expect(view?.badges.map((badge) => badge.lines)).toEqual([
    ['Objetivo 115.00 (+15.00%)', 'R:R 3.00'],
    ['Stop 95.00 (−5.00%)', '1 acción · riesgo 5.00'],
  ])
})

test('Should paint no zones and no labels for the other drawings', () => {
  expect(viewOf(trend, geometry, false, t, 'KO', tones)).toMatchObject({ zones: [], badges: [] })
})

test('Should write a text note at its point inside a box', () => {
  const note: Drawing = { ...base, kind: 'note', p1: { date: 'd100', value: 60 }, text: 'Earnings' }
  expect(viewOf(note, geometry, false, t)?.text).toEqual({ x: 108, y: 57, value: 'Earnings', align: 'left', box: { x: 100, y: 42, width: 72, height: 18 } })
})

test('Should write the text of a zone inside it at the left', () => {
  const zone: Drawing = { ...base, kind: 'zone', top: 100, bottom: 120, text: 'Demand' }
  expect(viewOf(zone, geometry, false, t)?.text).toEqual({ x: 8, y: 114, value: 'Demand', align: 'left' })
})

test('Should add the head of the arrow at the end of a trend line that has one', () => {
  const straight: Drawing = { ...base, p1: { date: 'd100', value: 50 }, p2: { date: 'd200', value: 50 }, extendRight: false, arrow: true }
  const segments = viewOf(straight, geometry, false, t)?.segments ?? []
  expect(segments).toHaveLength(3)
  const [, left, right] = segments
  expect(left[0]).toEqual({ x: 200, y: 50 })
  expect(left[1].x).toBeCloseTo(200 - 12 * Math.cos(Math.PI / 6), 6)
  expect(left[1].y).toBeCloseTo(50 - 12 * Math.sin(Math.PI / 6), 6)
  expect(right[1].y).toBeCloseTo(50 + 12 * Math.sin(Math.PI / 6), 6)
})
