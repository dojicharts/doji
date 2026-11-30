import { rsi } from '../../../packages/shared/rsi'
import type { Bar } from '../../../packages/shared/types'
import { log, setStatus } from './log'

export const showRsi = (bars: Bar[]): void => {
  const last = rsi(bars.map((bar) => bar.close), 14).at(-1)
  const text = typeof last === 'number' ? last.toFixed(2) : 'n/d'
  log(`reuse: packages/shared/rsi.ts sin cambios -> RSI 14 de AAPL = ${text}`)
  setStatus('s-rsi', `RSI 14: ${text}`)
}
