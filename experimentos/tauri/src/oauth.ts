import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { openUrl } from '@tauri-apps/plugin-opener'
import { log, setStatus } from './log'

const randomState = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

export const setupOauth = async (): Promise<void> => {
  let pending: { state: string; started: number } | null = null
  await listen<{ code: string; state: string; port: number }>('fake-oauth', (event) => {
    if (!pending) return log('oauth: callback sin sign-in pendiente')
    const ms = Math.round(performance.now() - pending.started)
    const match = event.payload.state === pending.state
    log(
      match
        ? `oauth: callback ok state=match port=${event.payload.port} code=${event.payload.code} ms=${ms}`
        : `oauth: state mismatch port=${event.payload.port} (rechazado) ms=${ms}`,
    )
    setStatus('s-oauth', match ? 'google falso: ok' : 'google falso: state distinto, rechazado')
    pending = null
  })
  document.getElementById('oauth')?.addEventListener('click', async () => {
    const state = randomState()
    pending = { state, started: performance.now() }
    try {
      const port = await invoke<number>('start_fake_sign_in', { state })
      log(`oauth: abriendo navegador port=${port} state=${state}`)
      await openUrl(`http://127.0.0.1:${port}/fake-google?state=${state}`)
    } catch (error) {
      log(`oauth: FAILED ${String(error)}`)
    }
  })
}
