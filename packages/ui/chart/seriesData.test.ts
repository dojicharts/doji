import { expect, test } from 'vitest'
import type { Bar } from '../../shared/types'
import { addWeekdays } from '../../shared/dates'
import { buildSeriesData, hoverAt, tickSeriesData } from './seriesData'

const colors = { volumeUp: 'up', volumeDown: 'down' }

const bar = (time: string, open: number, high: number, low: number, close: number, volume: number): Bar => ({
  time,
  open,
  high,
  low,
  close,
  volume,
})

test('Should colour volume by candle direction', () => {
  const daily = [bar('2026-11-18', 10, 12, 9, 11, 100), bar('2026-11-19', 11, 11, 8, 9, 200), bar('2026-11-20', 9, 9, 9, 9, 50)]
  expect(buildSeriesData(daily, 'D', 14, colors).volume).toEqual([
    { time: '2026-11-18', value: 100, color: 'up' },
    { time: '2026-11-19', value: 200, color: 'down' },
    { time: '2026-11-20', value: 50, color: 'up' },
  ])
})

test('Should pass candles through without the volume', () => {
  const out = buildSeriesData([bar('2026-11-20', 10, 12, 9, 11, 100)], 'D', 14, colors)
  expect(out.candles).toEqual([{ time: '2026-11-20', open: 10, high: 12, low: 9, close: 11 }])
  expect(out.bars).toEqual([bar('2026-11-20', 10, 12, 9, 11, 100)])
})

const candleColors = { ...colors, neutralCandle: '#B5AFA4' }
const neutral = { color: candleColors.neutralCandle, borderColor: candleColors.neutralCandle, wickColor: candleColors.neutralCandle }

test('Should colour equal opens and closes neutrally even when successive closes fall', () => {
  const daily = [
    bar('2025-04-02', 0.92627, 0.92747, 0.91974, 0.92627, 0),
    bar('2025-04-03', 0.9167, 0.91891, 0.8982, 0.9167, 0),
    bar('2025-04-04', 0.90549, 0.91201, 0.90029, 0.90549, 0),
  ]
  const plain = buildSeriesData(daily, 'D', 2, colors)
  const out = buildSeriesData(daily, 'D', 2, candleColors)
  expect(plain.candles).toEqual(daily.map(({ volume, ...ohlc }) => ohlc))
  expect(out.candles).toEqual(plain.candles.map((candle) => ({ ...candle, ...neutral })))
  expect(out.bars).toEqual(daily)
  expect(out.closes).toEqual(plain.closes)
  expect(out.rsi).toEqual(plain.rsi)
  expect(hoverAt(out, 2)).toEqual(hoverAt(plain, 2))
})

test('Should leave direction colours to the theme on both sides of an isolated tie, even for a move below display precision', () => {
  const daily = [
    bar('2025-04-02', 1, 1.1, 0.9, 1.000001, 100),
    bar('2025-04-03', 1, 1, 1, 1, 100),
    bar('2025-04-04', 1, 1.1, 0.8, 0.9, 100),
  ]
  const plain = buildSeriesData(daily, 'D', 2, colors).candles
  expect(buildSeriesData(daily, 'D', 2, candleColors).candles).toStrictEqual([plain[0], { ...plain[1], ...neutral }, plain[2]])
})

test('Should set and clear the neutral candle colours as a live close crosses the open', () => {
  const first = bar('2025-04-02', 10, 12, 9, 10, 100)
  const last = bar('2025-04-03', 10, 12, 8, 11, 200)
  let data = buildSeriesData([first, last], 'D', 2, candleColors)
  const original = data.candles[0]
  for (const close of [10, 9, 10, 11]) {
    const bars = [first, { ...last, close }]
    data = tickSeriesData(data, bars, 2, candleColors)
    expect(data).toStrictEqual(buildSeriesData(bars, 'D', 2, candleColors))
    expect(data.candles[0]).toBe(original)
    const candle = buildSeriesData(bars, 'D', 2, colors).candles[1]
    expect(data.candles[1]).toStrictEqual(close === last.open ? { ...candle, ...neutral } : candle)
  }
})

test('Should offer the closes as a line for chart types that draw one value per bar', () => {
  const daily = [bar('2026-11-19', 10, 12, 9, 11, 100), bar('2026-11-20', 11, 15, 10, 14, 200)]
  expect(buildSeriesData(daily, 'D', 14, colors).closes).toEqual([
    { time: '2026-11-19', value: 11 },
    { time: '2026-11-20', value: 14 },
  ])
})

test('Should keep one RSI entry per bar and leave the warm-up without value', () => {
  const daily = Array.from({ length: 20 }, (_, i) => bar(addWeekdays('2026-10-01', i), 10 + i, 11 + i, 9 + i, 10 + i, 1))
  const out = buildSeriesData(daily, 'D', 14, colors)
  expect(out.rsi).toHaveLength(20)
  expect(out.rsi[13]).toEqual({ time: daily[13].time })
  expect(out.rsi[14]).toEqual({ time: daily[14].time, value: 100 })
  expect(out.rsiMa).toHaveLength(20)
  expect(out.rsiMa[19]).toEqual({ time: daily[19].time })
})

test('Should average the RSI once fourteen values exist', () => {
  const daily = Array.from({ length: 30 }, (_, i) => bar(addWeekdays('2026-10-01', i), 10 + i, 11 + i, 9 + i, 10 + i, 1))
  const out = buildSeriesData(daily, 'D', 14, colors)
  expect(out.rsiMa[26]).toEqual({ time: daily[26].time })
  expect(out.rsiMa[27]).toEqual({ time: daily[27].time, value: 100 })
})

test('Should build weekly series from daily bars', () => {
  const daily = Array.from({ length: 10 }, (_, i) => bar(addWeekdays('2026-11-09', i), 10, 11, 9, 10, 1))
  const out = buildSeriesData(daily, 'W', 14, colors)
  expect(out.candles.map((candle) => candle.time)).toEqual(['2026-11-09', '2026-11-16'])
  expect(out.volume.map((item) => item.value)).toEqual([5, 5])
})

test('Should use the given RSI length', () => {
  const daily = Array.from({ length: 6 }, (_, i) => bar(addWeekdays('2026-11-09', i), 10 + i, 11 + i, 9 + i, 10 + i, 1))
  const out = buildSeriesData(daily, 'D', 3, colors)
  expect(out.rsi.map((item) => item.value)).toEqual([undefined, undefined, undefined, 100, 100, 100])
})

test('Should not fail with fewer bars than the RSI length', () => {
  const out = buildSeriesData([bar('2026-11-20', 1, 2, 1, 2, 5)], 'D', 14, colors)
  expect(out.candles).toHaveLength(1)
  expect(out.rsi).toEqual([{ time: '2026-11-20' }])
  expect(out.rsiMa).toEqual([{ time: '2026-11-20' }])
})

test('Should read the values under the cursor', () => {
  const daily = Array.from({ length: 30 }, (_, i) => bar(addWeekdays('2026-10-01', i), 10 + i, 11 + i, 9 + i, 10 + i, 7))
  const out = buildSeriesData(daily, 'D', 14, colors)
  expect(hoverAt(out, 28)).toEqual({ bar: daily[28], previousClose: 37, volumeMa: null, rsi: 100, rsiMa: 100, smas: [], bands: null, macd: null })
  expect(hoverAt(out, 0)).toEqual({ bar: daily[0], previousClose: null, volumeMa: null, rsi: null, rsiMa: null, smas: [], bands: null, macd: null })
})

test('Should read nothing outside the bars', () => {
  const out = buildSeriesData([bar('2026-11-20', 1, 2, 1, 2, 5)], 'D', 14, colors)
  expect(hoverAt(out, 1)).toBe(null)
  expect(hoverAt(out, -1)).toBe(null)
  expect(hoverAt(buildSeriesData([], 'D', 14, colors), 0)).toBe(null)
})

test('Should build one moving average per requested length', () => {
  const daily = [10, 20, 30, 40].map((close, i) => bar(addWeekdays('2026-11-09', i), close, close, close, close, 1))
  const out = buildSeriesData(daily, 'D', 14, colors, [{ length: 2 }, { length: 3 }])
  expect(out.smas).toHaveLength(2)
  expect(out.smas[0].map((item) => item.value)).toEqual([undefined, 15, 25, 35])
  expect(out.smas[1].map((item) => item.value)).toEqual([undefined, undefined, 20, 30])
  expect(out.smas[1].map((item) => item.time)).toEqual(daily.map((item) => item.time))
})

test('Should average weekly closes on the weekly timeframe', () => {
  const daily = Array.from({ length: 15 }, (_, i) => bar(addWeekdays('2026-11-09', i), i, i, i, i, 1))
  const out = buildSeriesData(daily, 'W', 14, colors, [{ length: 2 }])
  expect(out.smas[0].map((item) => item.value)).toEqual([undefined, 6.5, 11.5])
})

test('Should build no moving averages unless asked', () => {
  expect(buildSeriesData([bar('2026-11-20', 1, 2, 1, 2, 5)], 'D', 14, colors).smas).toEqual([])
})

test('Should read the moving averages under the cursor', () => {
  const daily = [10, 20, 30, 40].map((close, i) => bar(addWeekdays('2026-11-09', i), close, close, close, close, 1))
  const out = buildSeriesData(daily, 'D', 14, colors, [{ length: 2 }, { length: 3 }])
  expect(hoverAt(out, 1)?.smas).toEqual([15, null])
  expect(hoverAt(out, 3)?.smas).toEqual([35, 30])
})

test('Should return empty series for no bars', () => {
  const out = buildSeriesData([], 'D', 14, colors)
  expect([out.bars, out.candles, out.volume, out.rsi, out.rsiMa]).toEqual([[], [], [], [], []])
})

test('Should build monthly series from daily bars', () => {
  const bars = ['2026-10-29', '2026-10-30', '2026-11-02', '2026-11-03'].map((time, index) => ({
    time,
    open: 10 + index,
    high: 20 + index,
    low: 5 + index,
    close: 11 + index,
    volume: 100,
  }))
  const out = buildSeriesData(bars, 'M', 14, { volumeUp: 'u', volumeDown: 'd' })
  expect(out.bars.map((month) => month.time)).toEqual(['2026-10-29', '2026-11-02'])
  expect(out.bars[0]).toMatchObject({ open: 10, high: 21, low: 5, close: 12, volume: 200 })
})

const rising = [10, 20, 30, 40, 50, 60].map((close, i) => bar(addWeekdays('2026-11-09', i), close, close, close, close, 100 * (i + 1)))

test('Should build an exponential average when one is asked for', () => {
  const out = buildSeriesData([10, 10, 10, 22].map((close, i) => bar(addWeekdays('2026-11-09', i), close, close, close, close, 1)), 'D', 14, colors, [
    { length: 3, kind: 'ema' },
    { length: 3 },
  ])
  expect(out.smas[0].map((item) => item.value)).toEqual([undefined, undefined, 10, 16])
  expect(out.smas[1].map((item) => item.value)).toEqual([undefined, undefined, 10, 14])
})

test('Should average the volume over the asked length', () => {
  const out = buildSeriesData(rising, 'D', 14, colors, [], { volumeMa: 2 })
  expect(out.volumeMa.map((item) => item.value)).toEqual([undefined, 150, 250, 350, 450, 550])
})

test('Should build the three bands around the closes', () => {
  const out = buildSeriesData(rising, 'D', 14, colors, [], { bollinger: { length: 2, multiplier: 2 } })
  expect(out.bands?.basis.map((item) => item.value)).toEqual([undefined, 15, 25, 35, 45, 55])
  expect(out.bands?.upper.map((item) => item.value)).toEqual([undefined, 25, 35, 45, 55, 65])
  expect(out.bands?.lower.map((item) => item.value)).toEqual([undefined, 5, 15, 25, 35, 45])
})

test('Should build the MACD line, its signal and a histogram coloured by its sign', () => {
  const closes = [10, 10, 10, 10, 10, 14, 20, 28, 20, 8]
  const bars = closes.map((close, i) => bar(addWeekdays('2026-11-09', i), close, close, close, close, 1))
  const out = buildSeriesData(bars, 'D', 14, { ...colors, up: 'green', down: 'red' }, [], { macd: { fast: 2, slow: 4, signal: 2 } })
  expect(out.macd?.line).toHaveLength(bars.length)
  expect(out.macd?.line[2].value).toBeUndefined()
  expect(out.macd?.line[3].value).toBe(0)
  expect(out.macd?.signal[3].value).toBeUndefined()
  const histogram = out.macd?.histogram ?? []
  expect(histogram[7]).toMatchObject({ color: 'green' })
  expect(histogram[9]).toMatchObject({ color: 'red' })
  expect(histogram[3]).toEqual({ time: bars[3].time })
})

test('Should leave out the studies that are not asked for', () => {
  const out = buildSeriesData(rising, 'D', 14, colors)
  expect(out.volumeMa).toEqual([])
  expect(out.bands).toBeNull()
  expect(out.macd).toBeNull()
})

test('Should read the studies under the cursor', () => {
  const out = buildSeriesData(rising, 'D', 14, colors, [], {
    volumeMa: 2,
    bollinger: { length: 2, multiplier: 2 },
    macd: { fast: 2, slow: 4, signal: 2 },
  })
  const hover = hoverAt(out, 5)
  expect(hover?.volumeMa).toBe(550)
  expect(hover?.bands).toEqual({ basis: 55, upper: 65, lower: 45 })
  expect(hover?.macd?.line).toBeCloseTo(10, 9)
  expect(hoverAt(out, 0)?.volumeMa).toBeNull()
  expect(hoverAt(out, 0)?.bands).toEqual({ basis: null, upper: null, lower: null })
  expect(hoverAt(buildSeriesData(rising, 'D', 14, colors), 5)).toMatchObject({ volumeMa: null, bands: null, macd: null })
})

const drift = Array.from({ length: 260 }, (_, i) =>
  bar(addWeekdays('2026-01-05', i), 100 + Math.sin(i / 7) * 9, 112 + Math.sin(i / 7) * 9, 90 + Math.sin(i / 5) * 9, 100 + Math.sin(i / 3) * 9, 1000 + (i % 13) * 50),
)
const tickColors = { volumeUp: 'up', volumeDown: 'down', up: 'rise', down: 'fall' }
const averages = [{ length: 20 }, { length: 50 }, { length: 200, kind: 'ema' as const }]
const everyStudy = { volumeMa: 20, bollinger: { length: 20, multiplier: 2 }, macd: { fast: 12, slow: 26, signal: 9 } }

const moved = (bars: Bar[]): Bar[] => {
  const last = bars[bars.length - 1]
  return [...bars.slice(0, -1), { ...last, close: last.close * 1.07, high: last.high * 1.1, volume: last.volume + 500 }]
}

const appended = (bars: Bar[]): Bar[] => [...bars, { ...bars[bars.length - 1], time: '2027-03-01', close: 70, low: 60 }]

test.each([
  ['every study', drift, averages, everyStudy],
  ['no studies', drift, [], {}],
  ['only the average of the volume', drift, [], { volumeMa: 20 }],
  ['only the bands', drift, [], { bollinger: everyStudy.bollinger }],
  ['only the MACD', drift, [], { macd: everyStudy.macd }],
  ['fewer bars than the averages', drift.slice(0, 12), averages, everyStudy],
  ['one bar', drift.slice(0, 1), averages, everyStudy],
])('Should give from a live price the same series as building them all again, with %s', (_what, bars, lines, studies) => {
  const base = buildSeriesData(bars, 'D', 14, tickColors, lines, studies)

  for (const next of [moved(bars), appended(bars)]) {
    expect(tickSeriesData(base, next, 14, tickColors, lines, studies)).toStrictEqual(buildSeriesData(next, 'D', 14, tickColors, lines, studies))
  }
})

test('Should keep the points of the history, and leave them as they were', () => {
  const base = buildSeriesData(drift, 'D', 14, tickColors, averages, everyStudy)
  const before = structuredClone(base)

  const next = tickSeriesData(base, moved(drift), 14, tickColors, averages, everyStudy)

  expect(next.candles[0]).toBe(base.candles[0])
  expect(next.smas[0][100]).toBe(base.smas[0][100])
  expect(base).toEqual(before)
})
