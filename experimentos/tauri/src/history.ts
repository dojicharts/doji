import { fetch } from '@tauri-apps/plugin-http'
import { CandlestickSeries, createChart } from 'lightweight-charts'
import { createYahooProvider } from '../../../packages/core/provider/yahoo'
import { withTimeout } from '../../../packages/core/net'
import type { Bar } from '../../../packages/shared/types'
import { log, setStatus } from './log'

export const loadHistory = async (symbol: string): Promise<Bar[]> => {
  const provider = createYahooProvider({
    fetch: withTimeout(fetch, 8000),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => new Date(),
  })
  const started = performance.now()
  try {
    const history = await provider.history(symbol)
    const ms = Math.round(performance.now() - started)
    const { bars } = history
    log(`history: status=200 bars=${bars.length} first=${bars[0]?.time} last=${bars.at(-1)?.time} ms=${ms}`)
    setStatus('s-history', `histórico: 200, ${bars.length} barras, ${ms} ms`)
    const chart = createChart(document.getElementById('chart') as HTMLElement, {
      autoSize: true,
      layout: { background: { color: '#14121f' }, textColor: '#b9b3d9' },
      grid: { vertLines: { color: '#221e36' }, horzLines: { color: '#221e36' } },
    })
    chart.addSeries(CandlestickSeries).setData(bars)
    chart.timeScale().fitContent()
    return bars
  } catch (error) {
    const kind = (error as { kind?: string }).kind ?? 'error'
    log(`history: FAILED kind=${kind} message=${(error as Error).message} ms=${Math.round(performance.now() - started)}`)
    setStatus('s-history', `histórico: FALLO ${kind}`)
    return []
  }
}
