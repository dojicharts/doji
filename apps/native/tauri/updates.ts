import type { UpdatesApi } from '../../../packages/ui/api/client'
import { type Invoke, orFail } from './failure'

export type ListenUpdates = (event: string, handler: () => void) => Promise<() => void>

export const createTauriUpdates = (invoke: Invoke, listen: ListenUpdates): UpdatesApi => ({
  waiting: () => orFail(invoke<string | null>('update_waiting')),
  onWaiting: (hear) => {
    let open = true
    let leave: (() => void) | null = null
    // Once more when it is listening, or cannot: a version may have been ready before.
    listen('doji:update-ready', hear).then(
      (unlisten) => {
        if (!open) return unlisten()
        leave = unlisten
        hear()
      },
      () => {
        if (open) hear()
      },
    )
    return () => {
      open = false
      leave?.()
      leave = null
    }
  },
  restart: () => orFail(invoke<void>('update_restart')),
  texts: (texts) => orFail(invoke<void>('update_texts', { texts })),
})
