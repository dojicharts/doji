import type { DesktopApi } from '../../../packages/ui/api/client'
import { type Invoke, orFail } from './failure'

export const createTauriDesktop = (invoke: Invoke): DesktopApi => ({
  startAtLogin: {
    get: () => orFail(invoke<boolean>('start_at_login')),
    set: (on) => orFail(invoke<boolean>('set_start_at_login', { on })),
  },
  menuTexts: (texts) => orFail(invoke<void>('menu_texts', texts)),
})
