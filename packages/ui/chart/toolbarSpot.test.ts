import { expect, test } from 'vitest'
import { GAP, MARGIN, type Box, clipTo, toolbarSpot } from './toolbarSpot'

const area = { width: 1000, height: 600 }
const toolbar = { width: 300, height: 38 }
const legend: Box = { left: 4, top: 4, right: 404, bottom: 100 }

const inside = (spot: { left: number; top: number }, size = toolbar): Box => ({
  left: spot.left,
  top: spot.top,
  right: spot.left + size.width,
  bottom: spot.top + size.height,
})

const overlaps = (a: Box, b: Box): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

test('Should sit above the drawing, centred on it', () => {
  const spot = toolbarSpot({ shape: { left: 500, top: 300, right: 700, bottom: 360 }, area, toolbar, avoid: [legend] })
  expect(spot).toEqual({ left: 450, top: 300 - GAP - toolbar.height, up: false })
})

test('Should go below when there is no room above', () => {
  const spot = toolbarSpot({ shape: { left: 500, top: 20, right: 700, bottom: 80 }, area, toolbar, avoid: [] })
  expect(spot.top).toBe(80 + GAP)
  expect(spot.left).toBe(450)
})

test('Should never cover a legend', () => {
  const boxes: Box[] = [legend, { left: 4, top: 400, right: 300, bottom: 440 }]
  const shapes: Box[] = [
    { left: 20, top: 140, right: 200, bottom: 200 },
    { left: 100, top: 300, right: 300, bottom: 380 },
    { left: 30, top: 450, right: 120, bottom: 500 },
    { left: 600, top: 120, right: 900, bottom: 200 },
  ]
  for (const shape of shapes) {
    const spot = toolbarSpot({ shape, area, toolbar, avoid: boxes })
    expect(boxes.some((box) => overlaps(inside(spot), box))).toBe(false)
  }
})

test('Should go beside the legend when above the drawing would cover it', () => {
  const spot = toolbarSpot({ shape: { left: 40, top: 130, right: 200, bottom: 200 }, area, toolbar, avoid: [legend] })
  expect(spot.top).toBe(130 - GAP - toolbar.height)
  expect(spot.left).toBe(legend.right + GAP)
})

test('Should stay inside the chart', () => {
  const left = toolbarSpot({ shape: { left: 0, top: 300, right: 20, bottom: 340 }, area, toolbar, avoid: [] })
  const right = toolbarSpot({ shape: { left: 980, top: 300, right: 1000, bottom: 340 }, area, toolbar, avoid: [] })
  expect(left.left).toBe(MARGIN)
  expect(right.left).toBe(area.width - toolbar.width - MARGIN)
  const bottom = toolbarSpot({ shape: { left: 400, top: 590, right: 500, bottom: 598 }, area, toolbar, avoid: [] })
  expect(bottom.top + toolbar.height).toBeLessThanOrEqual(area.height - MARGIN)
})

test('Should sit under the legend when the drawing is out of sight', () => {
  const spot = toolbarSpot({ shape: null, area, toolbar, avoid: [legend, { left: 4, top: 400, right: 300, bottom: 440 }] })
  expect(spot.top).toBe(legend.bottom + MARGIN)
  expect(spot.left).toBe(350)
})

test('Should sit under the legend when no other place is free', () => {
  const wide: Box = { left: 0, top: 0, right: 1000, bottom: 600 }
  const spot = toolbarSpot({ shape: { left: 400, top: 300, right: 500, bottom: 340 }, area, toolbar, avoid: [wide] })
  expect(spot.top).toBe(wide.bottom + MARGIN)
})

test('Should open its panels upwards in the lower half', () => {
  const high = toolbarSpot({ shape: { left: 500, top: 100, right: 700, bottom: 160 }, area, toolbar, avoid: [] })
  const low = toolbarSpot({ shape: { left: 500, top: 500, right: 700, bottom: 560 }, area, toolbar, avoid: [] })
  expect([high.up, low.up]).toEqual([false, true])
})

test('Should sit under the legend when the drawing is below what the chart shows', () => {
  const spot = toolbarSpot({ shape: { left: 400, top: 750, right: 600, bottom: 750 }, area, toolbar, avoid: [legend] })
  expect(spot.top).toBe(legend.bottom + MARGIN)
  expect(spot.left).toBe(350)
})

test('Should sit under the legend when the drawing is out of sight on the left', () => {
  const spot = toolbarSpot({ shape: { left: -400, top: 300, right: -100, bottom: 340 }, area, toolbar, avoid: [legend] })
  expect(spot.top).toBe(legend.bottom + MARGIN)
  expect(spot.left).toBe(350)
})

test('Should not go above the drawing when that is outside the chart', () => {
  const spot = toolbarSpot({ shape: { left: 400, top: 580, right: 600, bottom: 700 }, area, toolbar, avoid: [] })
  expect(inside(spot).bottom).toBeLessThanOrEqual(area.height - MARGIN)
  expect(inside(spot).top).toBeGreaterThanOrEqual(MARGIN)
})

test('Should clip a drawing to the pane and drop it when none of it is on the pane', () => {
  const pane: Box = { left: 0, top: 0, right: 900, bottom: 500 }
  expect(clipTo({ left: 100, top: 400, right: 300, bottom: 800 }, pane)).toEqual({ left: 100, top: 400, right: 300, bottom: 500 })
  expect(clipTo({ left: 100, top: 100, right: 300, bottom: 200 }, pane)).toEqual({ left: 100, top: 100, right: 300, bottom: 200 })
  expect(clipTo({ left: 100, top: 600, right: 300, bottom: 800 }, pane)).toBeNull()
  expect(clipTo({ left: -400, top: 100, right: -100, bottom: 200 }, pane)).toBeNull()
})

const rows: Box[] = [
  { left: 4, top: 4, right: 430, bottom: 24 },
  { left: 4, top: 26, right: 174, bottom: 46 },
  { left: 4, top: 48, right: 156, bottom: 68 },
  { left: 4, top: 70, right: 332, bottom: 90 },
]
const narrow = { width: 490, height: 480 }

test('Should go under the last row of a legend of several rows, and not under the first', () => {
  const spot = toolbarSpot({ shape: null, area: narrow, toolbar, avoid: rows })
  expect(spot.top).toBe(90 + MARGIN)
})

test('Should never cover a row of the legend nor the drawing, wherever the drawing is on a narrow chart', () => {
  const lefts = [10, 100, 200, 300]
  const tops = [60, 100, 140, 200, 300, 420]
  for (const left of lefts) {
    for (const top of tops) {
      const shape: Box = { left, top, right: left + 60, bottom: top + 4 }
      const spot = toolbarSpot({ shape, area: narrow, toolbar, avoid: rows })
      expect(rows.some((row) => overlaps(inside(spot), row)), `${left},${top}`).toBe(false)
      expect(overlaps(inside(spot), shape), `${left},${top}`).toBe(false)
    }
  }
})

test('Should keep clear of the buttons of a row when they are part of its box', () => {
  const withButtons = rows.map((row, index) => (index === 3 ? { ...row, right: row.right + 68 } : row))
  const spot = toolbarSpot({ shape: { left: 40, top: 130, right: 100, bottom: 134 }, area: { width: 1000, height: 600 }, toolbar, avoid: withButtons })
  expect(withButtons.some((row) => overlaps(inside(spot), row))).toBe(false)
  expect(spot.left).toBeGreaterThanOrEqual(withButtons[3].right)
})
