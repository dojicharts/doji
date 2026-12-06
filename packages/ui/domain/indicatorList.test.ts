import { expect, test } from 'vitest'
import { DEFAULT_STATE, type Indicators } from '../../shared/types'
import { activeCount, averageName, isHidden, isOn, matches, withHidden, withOn, withoutIndicator } from './indicatorList'

const average = { id: 'a', length: 20, color: '#FF9800', width: 1 }
const other = { id: 'b', length: 50, color: '#2962FF', width: 2, kind: 'ema' as const }

const base: Indicators = DEFAULT_STATE.indicators

test('Should count the indicators that are on, each moving average included', () => {
  expect(activeCount(base)).toBe(4)
  expect(activeCount({ ...base, sma: [average, other] })).toBe(6)
  expect(activeCount({ ...base, macd: { ...base.macd, visible: true }, marks: { earnings: false, dividends: false } })).toBe(3)
})

test('Should find an indicator by part of its name, whatever the case and the accents', () => {
  expect(matches('bandas', ['Bandas de Bollinger'])).toBe(true)
  expect(matches('BOLLING', ['Bollinger Bands'])).toBe(true)
  expect(matches('señal', ['Senales'])).toBe(true)
  expect(matches('SENAL', ['Señales'])).toBe(true)
  expect(matches('bb', ['Bollinger Bands', 'BB'])).toBe(true)
  expect(matches('rsi', ['MACD'])).toBe(false)
  expect(matches('  ', ['MACD'])).toBe(true)
})

test('Should find the moving averages by "sma", "ema" or "average"', () => {
  const words = ['SMA', 'EMA', 'MA', 'moving average', 'average', averageName(average)]
  expect(['sma', 'ema', 'average', 'moving', 'SMA 20'].map((query) => matches(query, words))).toEqual([true, true, true, true, true])
  expect(matches('bollinger', words)).toBe(false)
})

test('Should name a moving average by its kind and length', () => {
  expect(averageName(average)).toBe('SMA 20')
  expect(averageName(other)).toBe('EMA 50')
})

test('Should switch an indicator on or off and show it again when it was hidden', () => {
  const hidden = { ...base, rsi: { ...base.rsi, hidden: true } }
  expect(isOn(withOn(base, 'bollinger', true), 'bollinger')).toBe(true)
  expect(isOn(withOn(base, 'earnings', false), 'earnings')).toBe(false)
  expect(isOn(withOn(base, 'dividends', false), 'dividends')).toBe(false)
  expect(withOn(hidden, 'rsi', true).rsi).toEqual({ ...base.rsi, visible: true, hidden: false })
  expect(withOn(hidden, 'rsi', false).rsi).toEqual({ ...base.rsi, visible: false, hidden: false })
  expect(withOn(base, 'levels', true).levels).toEqual({ visible: true, perSide: 3 })
  expect(withOn(base, 'divergences', true).divergences).toEqual({ visible: true })
})

test('Should hide and show volume, Bollinger, RSI, MACD and one average without touching the rest', () => {
  const state = { ...base, sma: [average, other] }
  expect(isHidden(state, 'volume')).toBe(false)
  for (const target of ['volume', 'bollinger', 'rsi', 'macd'] as const) {
    const hidden = withHidden(state, target, true)
    expect(isHidden(hidden, target)).toBe(true)
    expect(withHidden(hidden, target, false)).toEqual(state)
  }
  const hiddenAverage = withHidden(state, { average: 'a' }, true)
  expect(hiddenAverage.sma).toEqual([{ ...average, hidden: true }, other])
  expect(isHidden(hiddenAverage, { average: 'a' })).toBe(true)
  expect(isHidden(hiddenAverage, { average: 'b' })).toBe(false)
  expect(withHidden(hiddenAverage, { average: 'a' }, false)).toEqual(state)
  expect(withHidden(state, 'macd', true).volume).toBe(state.volume)
})

test('Should remove an average from the list and switch off any other indicator', () => {
  const state = { ...base, sma: [average, other], macd: { ...base.macd, visible: true, hidden: true } }
  expect(withoutIndicator(state, { average: 'a' }).sma).toEqual([other])
  expect(withoutIndicator(state, 'macd').macd).toEqual({ ...base.macd, visible: false, hidden: false })
  expect(withoutIndicator(state, 'volume').volume.visible).toBe(false)
})
