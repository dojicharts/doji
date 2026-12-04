import type { IChartApi } from 'lightweight-charts'
import { expect, test, vi } from 'vitest'
import { imageName, saveChartImage } from './screenshot'

test('Should name the image after the symbol, the timeframe and the day', () => {
  expect(imageName('AAPL', 'D', new Date(2026, 10, 23, 9, 5))).toBe('doji-AAPL-1D-2026-11-23.png')
  expect(imageName('BRK-B', 'W', new Date(2027, 0, 4))).toBe('doji-BRK-B-1W-2027-01-04.png')
})

test('Should keep only safe characters in the file name', () => {
  expect(imageName('^GSPC', 'D', new Date(2026, 10, 23))).toBe('doji-GSPC-1D-2026-11-23.png')
})

const chartDrawing = (blob: Blob | null): IChartApi =>
  ({ takeScreenshot: () => ({ toBlob: (done: (image: Blob | null) => void) => done(blob) }) }) as unknown as IChartApi

test('Should hand the PNG of the chart to the save it is given, with its name', () => {
  const save = vi.fn()
  const png = new Blob(['png'], { type: 'image/png' })
  saveChartImage(chartDrawing(png), 'doji-AAPL-1D-2026-11-23.png', save)
  expect(save).toHaveBeenCalledExactlyOnceWith(png, 'doji-AAPL-1D-2026-11-23.png')
})

test('Should save nothing when the canvas gives no image', () => {
  const save = vi.fn()
  saveChartImage(chartDrawing(null), 'doji-AAPL-1D-2026-11-23.png', save)
  expect(save).not.toHaveBeenCalled()
})
