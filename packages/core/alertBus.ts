import type { AlertEvent } from '../../shared/types'

type Listener = (alerts: AlertEvent[]) => void

export type AlertBus = { publish: (alerts: AlertEvent[]) => void; subscribe: (listener: Listener) => () => void; size: () => number }

export const createAlertBus = (): AlertBus => {
  const listeners = new Set<Listener>()
  return {
    publish: (alerts) =>
      listeners.forEach((listener) => {
        try {
          listener(alerts)
        } catch {
          listeners.delete(listener)
        }
      }),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    size: () => listeners.size,
  }
}
