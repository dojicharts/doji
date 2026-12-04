import type { IChartApi } from 'lightweight-charts'
import type { Timeframe } from '../../shared/types'

const twoDigits = (value: number): string => String(value).padStart(2, '0')

export const imageName = (symbol: string, timeframe: Timeframe, date: Date): string => {
  const day = `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`
  return `doji-${symbol.replace(/[^A-Za-z0-9.-]/g, '')}-1${timeframe}-${day}.png`
}

export const saveChartImage = (chart: IChartApi, name: string, save: (file: Blob, name: string) => void): void => {
  chart.takeScreenshot(true).toBlob((blob) => {
    if (blob) save(blob, name)
  })
}
