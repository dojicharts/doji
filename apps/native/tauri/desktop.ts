import type { DesktopApi } from '../../../packages/ui/api/client'
import type { AiSetup } from '../../../packages/ui/domain/aiSetup'
import { type Invoke, orFail } from './failure'

const CHUNK = 0x8000

const base64Of = async (file: Blob): Promise<string> => {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const parts: string[] = []
  for (let start = 0; start < bytes.length; start += CHUNK) {
    parts.push(String.fromCharCode(...bytes.subarray(start, start + CHUNK)))
  }
  return btoa(parts.join(''))
}

export const createTauriDesktop = (invoke: Invoke, system: AiSetup['system']): DesktopApi => ({
  startAtLogin: {
    get: () => orFail(invoke<boolean>('start_at_login')),
    set: (on) => orFail(invoke<boolean>('set_start_at_login', { on })),
  },
  saveFile: async (name, file, failed) => orFail(invoke<boolean>('save_file', { name, content: await base64Of(file), failed })),
  menuTexts: (texts) => orFail(invoke<void>('menu_texts', texts)),
  aiSetup: async () => ({ ...(await orFail(invoke<{ command: string; temporary: boolean }>('mcp_command'))), args: ['--mcp'], system }),
})
