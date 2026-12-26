import { renderHook } from '@testing-library/react'
import { LineStyle, type Logical } from 'lightweight-charts'
import { expect, test, vi } from 'vitest'
import type { ExtendedQuote, ScaleMode } from '../../shared/types'
import type { ChartHandles } from './useChart'
import { createExtendedFit, extendedLineOptions, useExtendedLine } from './useExtendedLine'

const colors = { pre: '#FF9800', post: '#2962FF' }
const pre: ExtendedQuote = { session: 'pre', price: 231.1, changePercent: 0.76 }
const post: ExtendedQuote = { session: 'post', price: 228, changePercent: -0.5 }

const fakeSeries = () => {
  const line = { applyOptions: vi.fn() }
  const main = {
    createPriceLine: vi.fn(() => line),
    removePriceLine: vi.fn(),
    attachPrimitive: vi.fn(),
    detachPrimitive: vi.fn(),
  }
  return { line, main }
}

const handlesOf = (main: unknown, alive = true): ChartHandles => ({ main, isAlive: () => alive }) as unknown as ChartHandles

test('Should draw the line at the extended price, in the colour of its session, with its percent beside it', () => {
  expect(extendedLineOptions(pre, colors, 'AAPL', 'normal')).toEqual({
    price: 231.1,
    color: '#FF9800',
    lineWidth: 1,
    lineStyle: LineStyle.LargeDashed,
    axisLabelVisible: true,
    axisLabelTextColor: '#0E0D0C',
    title: '+0.76%',
  })
  expect(extendedLineOptions(post, colors, 'AAPL', 'normal')).toMatchObject({ price: 228, color: '#2962FF', axisLabelTextColor: '#FFFFFF', title: '−0.50%' })
  expect(extendedLineOptions(post, { pre: '#FF9800', post: '#5B9CF6' }, 'AAPL', 'normal').axisLabelTextColor).toBe('#0E0D0C')
})

test.each([
  ['normal', '+0.76%'],
  ['log', '+0.76%'],
  ['percent', '231.10 +0.76%'],
  ['indexed', '231.10 +0.76%'],
] as const)('Should name the price beside the percent when the %s axis does not show it', (scale, title) => {
  expect(extendedLineOptions(pre, colors, 'AAPL', scale).title).toBe(title)
})

test('Should write the price beside the percent with the decimals of its symbol', () => {
  expect(extendedLineOptions({ session: 'pre', price: 1.08125, changePercent: 0.1 }, colors, 'EURUSD=X', 'percent').title).toBe('1.0813 +0.10%')
})

test('Should ask the scale to fit the price only while the last bar is in sight', () => {
  let price: number | null = 250
  const fit = createExtendedFit({ price: () => price, lastIndex: () => 99 })
  const asked = (from: number, to: number) => fit.autoscaleInfo?.(from as Logical, to as Logical)
  expect(asked(50, 104)).toEqual({ priceRange: { minValue: 250, maxValue: 250 } })
  expect(asked(99, 99)).toEqual({ priceRange: { minValue: 250, maxValue: 250 } })
  expect(asked(0, 98)).toBeNull()
  expect(asked(100, 160)).toBeNull()
  price = null
  expect(asked(50, 104)).toBeNull()
})

const setup = (extended: ExtendedQuote | null = pre) => {
  const series = fakeSeries()
  let props = { handles: handlesOf(series.main), extended, symbol: 'AAPL', scale: 'normal' as ScaleMode, lastIndex: 99, colors }
  const view = renderHook((given: typeof props) => useExtendedLine(given), { initialProps: props })
  const update = (over: Partial<typeof props>) => {
    props = { ...props, ...over }
    view.rerender(props)
  }
  return { ...series, update }
}

test('Should add one line and follow its price, its session and the colours of the theme', () => {
  const { main, line, update } = setup()
  expect(main.createPriceLine).toHaveBeenCalledTimes(1)
  expect(main.createPriceLine).toHaveBeenCalledWith(extendedLineOptions(pre, colors, 'AAPL', 'normal'))
  expect(main.attachPrimitive).toHaveBeenCalledTimes(1)
  update({ extended: { ...pre, price: 240, changePercent: 4.69 } })
  expect(line.applyOptions).toHaveBeenLastCalledWith(expect.objectContaining({ price: 240, title: '+4.69%' }))
  update({ extended: post })
  expect(line.applyOptions).toHaveBeenLastCalledWith(expect.objectContaining({ price: 228, color: '#2962FF', title: '−0.50%' }))
  update({ colors: { pre: '#111111', post: '#222222' } })
  expect(line.applyOptions).toHaveBeenLastCalledWith(expect.objectContaining({ color: '#222222' }))
  expect(main.createPriceLine).toHaveBeenCalledTimes(1)
  expect(main.attachPrimitive).toHaveBeenCalledTimes(1)
})

test('Should put the price in the label, and take it out, as the scale of the axis changes', () => {
  const { main, line, update } = setup()
  update({ scale: 'percent' })
  expect(line.applyOptions).toHaveBeenLastCalledWith(expect.objectContaining({ title: '231.10 +0.76%' }))
  update({ scale: 'normal' })
  expect(line.applyOptions).toHaveBeenLastCalledWith(expect.objectContaining({ title: '+0.76%' }))
  expect(main.createPriceLine).toHaveBeenCalledTimes(1)
})

test('Should fit the scale to the latest price and last bar', () => {
  const { main, update } = setup()
  const fit = main.attachPrimitive.mock.calls[0][0]
  update({ extended: { ...pre, price: 260 }, lastIndex: 100 })
  expect(fit.autoscaleInfo(0, 99)).toBeNull()
  expect(fit.autoscaleInfo(50, 100)).toEqual({ priceRange: { minValue: 260, maxValue: 260 } })
})

test('Should take the line and its fit away without extended price, and bring them back with it', () => {
  const { main, line, update } = setup()
  const fit = main.attachPrimitive.mock.calls[0][0]
  update({ extended: null })
  expect(main.removePriceLine).toHaveBeenCalledWith(line)
  expect(main.detachPrimitive).toHaveBeenCalledWith(fit)
  update({ extended: post })
  expect(main.createPriceLine).toHaveBeenCalledTimes(2)
  expect(main.createPriceLine).toHaveBeenLastCalledWith(extendedLineOptions(post, colors, 'AAPL', 'normal'))
})

test('Should draw nothing without extended price', () => {
  const { main } = setup(null)
  expect(main.createPriceLine).not.toHaveBeenCalled()
  expect(main.attachPrimitive).not.toHaveBeenCalled()
})

test('Should move the line to the new main series when the chart type changes', () => {
  const { main, line, update } = setup()
  const next = fakeSeries()
  update({ handles: handlesOf(next.main) })
  expect(main.removePriceLine).toHaveBeenCalledWith(line)
  expect(next.main.createPriceLine).toHaveBeenCalledWith(extendedLineOptions(pre, colors, 'AAPL', 'normal'))
  expect(next.main.attachPrimitive).toHaveBeenCalledTimes(1)
})

test('Should leave a chart already gone alone', () => {
  const series = fakeSeries()
  const view = renderHook(() => useExtendedLine({ handles: handlesOf(series.main, false), extended: pre, symbol: 'AAPL', scale: 'normal', lastIndex: 99, colors }))
  view.unmount()
  expect(series.main.removePriceLine).not.toHaveBeenCalled()
  expect(series.main.detachPrimitive).not.toHaveBeenCalled()
})
