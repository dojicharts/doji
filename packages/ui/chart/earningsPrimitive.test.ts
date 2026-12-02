import { expect, test } from 'vitest'
import type { EarningsMark } from './earningsMarks'
import { createEarningsPrimitive } from './earningsPrimitive'

type Matrix = { tx: number; ty: number; sx: number; sy: number }

const paint = (marks: EarningsMark[], ratio: number): string[] => {
  const calls: string[] = []
  let matrix: Matrix = { tx: 0, ty: 0, sx: 1, sy: 1 }
  const saved: Matrix[] = []
  const context = {
    font: '',
    textAlign: '',
    textBaseline: '',
    lineWidth: 0,
    fillStyle: '',
    strokeStyle: '',
    save: () => saved.push({ ...matrix }),
    restore: () => {
      matrix = saved.pop() ?? matrix
    },
    translate: (x: number, y: number) => {
      matrix = { ...matrix, tx: matrix.tx + matrix.sx * x, ty: matrix.ty + matrix.sy * y }
    },
    scale: (x: number, y: number) => {
      matrix = { ...matrix, sx: matrix.sx * x, sy: matrix.sy * y }
    },
    beginPath: () => undefined,
    fill: () => calls.push(`fill ${context.fillStyle}`),
    stroke: () => calls.push(`stroke ${context.strokeStyle}`),
    arc: (x: number, y: number, radius: number) =>
      calls.push(`arc ${matrix.tx + matrix.sx * x},${matrix.ty + matrix.sy * y} ${matrix.sx * radius}`),
    fillText: (text: string, x: number, y: number) =>
      calls.push(`text ${text} ${matrix.tx + matrix.sx * x},${matrix.ty + matrix.sy * y} ${context.fillStyle}`),
  }
  const primitive = createEarningsPrimitive({
    marks: () => marks,
    colors: () => ({ past: '#8F897E', next: '#7C5CFF', background: '#151412', text: '#151412', beat: '#00AA00', miss: '#DD0000' }),
  })
  const mediaSize = { width: 980, height: 578 }
  primitive.paneViews?.()[0].renderer()?.draw({
    useMediaCoordinateSpace: (callback: (scope: unknown) => void) => {
      matrix = { tx: 0, ty: 0, sx: ratio, sy: ratio }
      callback({ context, mediaSize, horizontalPixelRatio: ratio, verticalPixelRatio: ratio })
    },
    useBitmapCoordinateSpace: (callback: (scope: unknown) => void) => {
      matrix = { tx: 0, ty: 0, sx: 1, sy: 1 }
      callback({ context, mediaSize, horizontalPixelRatio: ratio, verticalPixelRatio: ratio })
    },
  } as never)
  return calls
}

test.each([
  [1, ['arc 740.5,568 7', 'fill #8F897E', 'text E 740.5,568 #151412', 'arc 50.5,568 7', 'fill #8F897E', 'text D 50.5,568 #151412']],
  [2, ['arc 1480,1136 14', 'fill #8F897E', 'text E 1480,1136 #151412', 'arc 101,1136 14', 'fill #8F897E', 'text D 101,1136 #151412']],
])('Should paint each earnings and dividend badge centred on whole device pixels, at pixel ratio %s', (ratio, expected) => {
  const marks: EarningsMark[] = [
    { x: 740.2422360248447, kind: 'past' },
    { x: 50.31677018633536, kind: 'dividend' },
  ]
  expect(paint(marks, ratio)).toEqual(expected)
})

test.each([1, 2])('Should paint a badge the same when the time scale moves it by less than a pixel, at pixel ratio %s', (ratio) => {
  const at = (x: number) => paint([{ x, kind: 'past' }], ratio)
  expect(at(740.2432360248447)).toEqual(at(740.2422360248447))
})

test('Should paint a filled mark for a past report and a dividend and a hollow one for the next, near the bottom of the pane', () => {
  const marks: EarningsMark[] = [
    { x: 120, kind: 'past' },
    { x: 180, kind: 'next' },
    { x: 120, kind: 'dividend', row: 1 },
    { x: 240, kind: 'past', tone: 'beat' },
    { x: 260, kind: 'past', tone: 'miss' },
  ]
  expect(paint(marks, 1)).toEqual([
    'arc 120.5,568 7',
    'fill #8F897E',
    'text E 120.5,568 #151412',
    'arc 180.5,568 7',
    'fill #151412',
    'stroke #7C5CFF',
    'text E 180.5,568 #7C5CFF',
    'arc 120.5,551 7',
    'fill #8F897E',
    'text D 120.5,551 #151412',
    'arc 240.5,568 7',
    'fill #00AA00',
    'text E 240.5,568 #151412',
    'arc 260.5,568 7',
    'fill #DD0000',
    'text E 260.5,568 #151412',
  ])
})
