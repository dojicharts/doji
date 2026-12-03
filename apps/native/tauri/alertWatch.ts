import type { FiredElsewhere } from '../../../packages/core/alertPlan'
import type { AlertWatch } from '../../../packages/core/ports'
import { type Invoke, orFail } from './failure'

export type Listen = (event: string, handler: (event: { payload: FiredElsewhere[] }) => void) => Promise<() => void>

export const createTauriAlertWatch = (invoke: Invoke, listen: Listen): AlertWatch => ({
  plan: (plan) => orFail(invoke<void>('alerts_plan', { plan })),
  closes: (symbol, daily) => orFail(invoke<void>('alerts_closes', { symbol, daily })),
  pending: () => orFail(invoke<FiredElsewhere[]>('alerts_pending')),
  recorded: (ids, plan) => orFail(invoke<void>('alerts_recorded', { ids, plan })),
  onFired: (listener) => {
    let open = true
    let leave: (() => void) | null = null
    listen('doji:alerts-fired', (event) => listener(event.payload)).then(
      (unlisten) => {
        if (open) leave = unlisten
        else unlisten()
      },
      () => undefined,
    )
    return () => {
      open = false
      leave?.()
      leave = null
    }
  },
})
