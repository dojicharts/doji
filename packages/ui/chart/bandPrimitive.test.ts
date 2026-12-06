import { expect, test } from 'vitest'
import { createBandPrimitive } from './bandPrimitive'

const paint = (visible: boolean | undefined): string[] => {
  const calls: string[] = []
  const context = {
    fillStyle: '',
    fillRect: (x: number, y: number, width: number, height: number) => calls.push(`${context.fillStyle} ${x},${y},${width},${height}`),
  }
  const primitive = createBandPrimitive(70, 30, 'purple')
  primitive.attached?.({
    series: { priceToCoordinate: (price: number) => 100 - price, options: () => ({ visible }) },
    requestUpdate: () => undefined,
  } as never)
  const [view] = primitive.paneViews?.() ?? []
  const target = { useMediaCoordinateSpace: (draw: (scope: object) => void) => draw({ context, mediaSize: { width: 500, height: 200 } }) }
  view.renderer()?.drawBackground?.(target as never)
  return calls
}

test('Should paint a band between its two prices across the pane', () => {
  expect(paint(true)).toEqual(['purple 0,30,500,40'])
  expect(paint(undefined)).toEqual(['purple 0,30,500,40'])
})

test('Should paint nothing while its series is hidden', () => {
  expect(paint(false)).toEqual([])
})
