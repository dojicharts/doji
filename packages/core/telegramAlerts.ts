import { momentOf, sameCrossing } from '../shared/alertHistory'
import type { AlertEvent } from '../shared/types'
import { alertMessage } from './alertMessage'
import type { LocalStateFile } from './stateStore'

// Each save puts off the upload, so while alerts keep firing their records would stay here until the decision. A look
// once the upload delay of one has passed takes them to Drive in time.
export const PUBLISH_AFTER_MS = 3_000
// Long enough for the records of two computers that saw the same alert to reach Drive.
export const TELL_AFTER_MS = 10_000
// From an alert to when its receipt should be here: the look of the computer that tells it, the 8 s that Telegram may
// take, its save and the look that takes it to Drive.
export const RECEIPT_WAIT_MS = 30_000

type Deps = {
  send: (text: string) => Promise<boolean>
  // Whether this computer is keeping its settings in Drive, as things stand.
  synced: () => Promise<boolean>
  // Compares them with Drive now. True when that went well.
  look: () => Promise<boolean>
  history: () => Promise<AlertEvent[]>
  // Writes down that Telegram took an alert, and takes that to Drive.
  told: (alert: AlertEvent) => Promise<void>
  now: () => number
  setTimer: (run: () => void, ms: number) => unknown
}

// Of two records of one crossing Drive keeps one, and the other computer loses its own: this finds the one that stayed.
const recordOf = (history: AlertEvent[], alert: AlertEvent): AlertEvent | undefined =>
  history.find((event) => event.id === alert.id) ?? history.find((event) => sameCrossing(event, alert))

// Writes the receipt of an alert on its record, for the other computers to see through Drive. True when it did. One
// that cannot be written costs a message too many, never one lost.
export const markTold =
  (store: Pick<LocalStateFile, 'receipt'>) =>
  (alert: AlertEvent): Promise<boolean> =>
    store
      .receipt((history) => {
        const record = recordOf(history, alert)
        // A receipt on the record of another chat would keep its other computers from telling it.
        return record && (record.telegram === undefined || record.telegram === alert.telegram) ? record : undefined
      })
      .catch(() => false)

// Tells Telegram the alerts recorded for the chat of this computer, once among the computers that share Drive. The one
// whose record Drive keeps tells it and writes a receipt. The others leave it to that one only if it tells the same
// chat, and tell it themselves if no receipt comes: one message too many is better than one lost.
export const createTelegramAlerts = (deps: Deps): { tell: (alerts: AlertEvent[]) => void } => {
  const send = (alert: AlertEvent): void => {
    deps.send(alertMessage(alert)).catch(() => undefined)
  }

  // As `send`, among computers that share Drive, which wait for the receipt.
  const deliver = (alert: AlertEvent): void => {
    deps
      .send(alertMessage(alert))
      .then((took) => (took ? deps.told(alert) : undefined))
      .catch(() => undefined)
  }

  // The history once compared with Drive. Null when that cannot be had.
  const compared = async (): Promise<AlertEvent[] | null> => {
    const looked = await deps.look().catch(() => false)
    return looked ? deps.history().catch(() => null) : null
  }

  const lookAgain = async (alert: AlertEvent): Promise<void> => {
    const history = await compared()
    const record = history && recordOf(history, alert)
    if (!(record && record.telegram === alert.telegram && record.told)) deliver(alert)
  }

  // The other computer may have seen the crossing after this one did.
  const waitFor = (alert: AlertEvent, other: AlertEvent): void => {
    const due = Math.max(momentOf(alert), momentOf(other)) + RECEIPT_WAIT_MS
    deps.setTimer(() => {
      lookAgain(alert).catch(() => deliver(alert))
    }, Math.max(0, due - deps.now()))
  }

  const decideKept = async (alerts: AlertEvent[]): Promise<void> => {
    const history = await compared()
    alerts.forEach((alert) => {
      const record = history && recordOf(history, alert)
      if (record?.told && record.telegram === alert.telegram) return
      if (!record || record.id === alert.id || record.telegram !== alert.telegram) deliver(alert)
      else if (!record.told) waitFor(alert, record)
    })
  }

  const decide = async (alerts: AlertEvent[]): Promise<void> => {
    if (!(await deps.synced())) return alerts.forEach(send)
    deps.setTimer(() => {
      deps.look().catch(() => undefined)
    }, PUBLISH_AFTER_MS)
    deps.setTimer(() => {
      decideKept(alerts).catch(() => alerts.forEach(deliver))
    }, TELL_AFTER_MS)
  }

  const tell = (alerts: AlertEvent[]): void => {
    const marked = alerts.filter((alert) => alert.telegram !== undefined)
    if (marked.length > 0) decide(marked).catch(() => marked.forEach(send))
  }

  return { tell }
}
