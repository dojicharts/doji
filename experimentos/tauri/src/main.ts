import { invoke } from '@tauri-apps/api/core'
import { loadHistory } from './history'
import { probeCrumb, probeSummaryReuse } from './crumb'
import { probeDecode } from './decode'
import { log } from './log'
import { setupOauth } from './oauth'
import { showRsi } from './reuse'
import { startStream } from './stream'
import { startTimers } from './timers'

const run = async (): Promise<void> => {
  log(`js:dom-ready ${Date.now()}`)
  probeDecode()
  const bars = await loadHistory('AAPL')
  log(`js:history-drawn ${Date.now()}`)
  showRsi(bars)
  await probeCrumb()
  await probeSummaryReuse()
  const mode = await invoke<string | null>('spike_env', { name: 'SPIKE_WS_MODE' })
  startStream(mode === 'webview' ? 'webview' : 'plugin')
  startTimers()
  await setupOauth()
  const auto = await invoke<string | null>('spike_env', { name: 'SPIKE_AUTO_OAUTH' })
  if (auto) setTimeout(() => document.getElementById('oauth')?.click(), (Number(auto) || 5) * 1000)
}

void run()
