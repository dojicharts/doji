import type { CandlestickData } from 'lightweight-charts'
import type { Bar, Timeframe } from '../../shared/types'
import { toMonthly } from '../domain/monthly'
import { ema, rsi, sma } from '../../shared/rsi'
import { bollinger, macd } from '../domain/studies'
import { toWeekly } from '../domain/weekly'

export type ValuePoint = { time: string; value?: number }

export type ColoredPoint = ValuePoint & { color?: string }

export type AverageSpec = { length: number; kind?: 'ema' }

export type Studies = {
  volumeMa?: number
  bollinger?: { length: number; multiplier: number }
  macd?: { fast: number; slow: number; signal: number }
}

export type BandsData = { basis: ValuePoint[]; upper: ValuePoint[]; lower: ValuePoint[] }

export type MacdData = { line: ValuePoint[]; signal: ValuePoint[]; histogram: ColoredPoint[] }

export type SeriesData = {
  bars: Bar[]
  candles: CandlestickData<string>[]
  closes: { time: string; value: number }[]
  volume: { time: string; value: number; color: string }[]
  volumeMa: ValuePoint[]
  rsi: ValuePoint[]
  rsiMa: ValuePoint[]
  smas: ValuePoint[][]
  bands: BandsData | null
  macd: MacdData | null
}

export type HoverValues = {
  bar: Bar
  previousClose: number | null
  volumeMa: number | null
  rsi: number | null
  rsiMa: number | null
  smas: (number | null)[]
  bands: { basis: number | null; upper: number | null; lower: number | null } | null
  macd: { line: number | null; signal: number | null; histogram: number | null } | null
}

type SeriesColors = { volumeUp: string; volumeDown: string; up?: string; down?: string; neutralCandle?: string }

export const RSI_MA_LENGTH = 14

const AGGREGATE: Record<Timeframe, (daily: Bar[]) => Bar[]> = { D: (daily) => daily, W: toWeekly, M: toMonthly }

const valueAt = (points: ValuePoint[], index: number): number | null => points[index]?.value ?? null

export const hoverAt = (data: SeriesData, index: number): HoverValues | null => {
  const bar = index >= 0 ? data.bars[index] : undefined
  if (!bar) return null
  return {
    bar,
    previousClose: data.bars[index - 1]?.close ?? null,
    volumeMa: valueAt(data.volumeMa, index),
    rsi: valueAt(data.rsi, index),
    rsiMa: valueAt(data.rsiMa, index),
    smas: data.smas.map((points) => valueAt(points, index)),
    bands: data.bands && {
      basis: valueAt(data.bands.basis, index),
      upper: valueAt(data.bands.upper, index),
      lower: valueAt(data.bands.lower, index),
    },
    macd: data.macd && {
      line: valueAt(data.macd.line, index),
      signal: valueAt(data.macd.signal, index),
      histogram: valueAt(data.macd.histogram, index),
    },
  }
}

const pointAt = (bars: Bar[], values: (number | null)[], index: number): ValuePoint => {
  const value = values[index]
  return value === null ? { time: bars[index].time } : { time: bars[index].time, value }
}

const toPoints = (bars: Bar[], values: (number | null)[]): ValuePoint[] => bars.map((_bar, index) => pointAt(bars, values, index))

const toCandle = ({ time, open, high, low, close }: Bar, neutral?: string): CandlestickData<string> => {
  const candle = { time, open, high, low, close }
  // The chart defaults ties to the rising colour, even when the provider only has closing prices.
  if (open === close && neutral) return { ...candle, color: neutral, borderColor: neutral, wickColor: neutral }
  return candle
}

const toClose = ({ time, close }: Bar) => ({ time, value: close })

const toVolume = (bar: Bar, colors: SeriesColors) => ({
  time: bar.time,
  value: bar.volume,
  color: bar.close >= bar.open ? colors.volumeUp : colors.volumeDown,
})

const toHistogram = (point: ValuePoint, colors: SeriesColors): ColoredPoint => {
  if (point.value === undefined) return point
  return { ...point, color: point.value < 0 ? (colors.down ?? colors.volumeDown) : (colors.up ?? colors.volumeUp) }
}

const toBands = (bars: Bar[], closes: number[], study: Studies['bollinger']): BandsData | null => {
  if (!study) return null
  const bands = bollinger(closes, study.length, study.multiplier)
  return { basis: toPoints(bars, bands.basis), upper: toPoints(bars, bands.upper), lower: toPoints(bars, bands.lower) }
}

const toMacd = (bars: Bar[], closes: number[], study: Studies['macd'], colors: SeriesColors): MacdData | null => {
  if (!study) return null
  const values = macd(closes, study.fast, study.slow, study.signal)
  return {
    line: toPoints(bars, values.macd),
    signal: toPoints(bars, values.signal),
    histogram: toPoints(bars, values.histogram).map((point) => toHistogram(point, colors)),
  }
}

export const buildSeriesData = (
  daily: Bar[],
  timeframe: Timeframe,
  rsiLength: number,
  colors: SeriesColors,
  averages: AverageSpec[] = [],
  studies: Studies = {},
): SeriesData => {
  const bars = AGGREGATE[timeframe](daily)
  const closes = bars.map((bar) => bar.close)
  const rsiValues = rsi(closes, rsiLength)
  return {
    bars,
    candles: bars.map((bar) => toCandle(bar, colors.neutralCandle)),
    closes: bars.map(toClose),
    volume: bars.map((bar) => toVolume(bar, colors)),
    volumeMa: studies.volumeMa
      ? toPoints(
          bars,
          sma(
            bars.map((bar) => bar.volume),
            studies.volumeMa,
          ),
        )
      : [],
    rsi: toPoints(bars, rsiValues),
    rsiMa: toPoints(bars, sma(rsiValues, RSI_MA_LENGTH)),
    smas: averages.map(({ length, kind }) => toPoints(bars, kind === 'ema' ? ema(closes, length) : sma(closes, length))),
    bands: toBands(bars, closes, studies.bollinger),
    macd: toMacd(bars, closes, studies.macd, colors),
  }
}

// A live price only changes the last daily bar, so only the last point of each series is new: the others are those
// already built for the history, instead of as many new objects as it has bars, several times a second.
export const tickSeriesData = (
  base: SeriesData,
  bars: Bar[],
  rsiLength: number,
  colors: SeriesColors,
  averages: AverageSpec[] = [],
  studies: Studies = {},
): SeriesData => {
  const last = bars.length - 1
  const closes = bars.map((bar) => bar.close)
  const rsiValues = rsi(closes, rsiLength)
  const ending = <T,>(points: T[], point: T): T[] => {
    const next = points.slice()
    next[last] = point
    return next
  }
  const line = (points: ValuePoint[], values: (number | null)[]) => ending(points, pointAt(bars, values, last))
  const bands = studies.bollinger && bollinger(closes, studies.bollinger.length, studies.bollinger.multiplier)
  const waves = studies.macd && macd(closes, studies.macd.fast, studies.macd.slow, studies.macd.signal)
  return {
    bars,
    candles: ending(base.candles, toCandle(bars[last], colors.neutralCandle)),
    closes: ending(base.closes, toClose(bars[last])),
    volume: ending(base.volume, toVolume(bars[last], colors)),
    volumeMa: studies.volumeMa
      ? line(
          base.volumeMa,
          sma(
            bars.map((bar) => bar.volume),
            studies.volumeMa,
          ),
        )
      : [],
    rsi: line(base.rsi, rsiValues),
    rsiMa: line(base.rsiMa, sma(rsiValues, RSI_MA_LENGTH)),
    smas: averages.map(({ length, kind }, index) => line(base.smas[index], kind === 'ema' ? ema(closes, length) : sma(closes, length))),
    bands:
      bands && base.bands
        ? { basis: line(base.bands.basis, bands.basis), upper: line(base.bands.upper, bands.upper), lower: line(base.bands.lower, bands.lower) }
        : null,
    macd:
      waves && base.macd
        ? {
            line: line(base.macd.line, waves.macd),
            signal: line(base.macd.signal, waves.signal),
            histogram: ending(base.macd.histogram, toHistogram(pointAt(bars, waves.histogram, last), colors)),
          }
        : null,
  }
}
