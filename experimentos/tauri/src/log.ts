import { invoke } from '@tauri-apps/api/core'

export const log = (line: string): void => {
  void invoke('spike_log', { line }).catch(() => {})
  const box = document.getElementById('log')
  if (!box) return
  box.textContent += `${new Date().toISOString().slice(11, 23)} ${line}\n`
  box.scrollTop = box.scrollHeight
}

export const setStatus = (id: string, text: string): void => {
  const element = document.getElementById(id)
  if (element) element.textContent = text
}
