import { expect, test } from 'vitest'
import { type AlertEvent, DEFAULT_STATE } from '../shared/types'
import { alertMessage } from './alertMessage'
import { createMemoryPorts } from './memoryPorts'
import { createStateStore } from './stateStore'
import { PUBLISH_AFTER_MS, RECEIPT_WAIT_MS, TELL_AFTER_MS, createTelegramAlerts, markTold } from './telegramAlerts'

const MINE = 'aaaaaaaaaaaa'
const NOW = Date.parse('2026-11-24T12:00:00.000Z')

const event = (id: string, over: Partial<AlertEvent> = {}): AlertEvent => ({
  id,
  symbol: 'KO',
  level: 60,
  price: 59,
  direction: 'down',
  at: '2026-11-24T12:00:00.000Z',
  text: null,
  telegram: MINE,
  ...over,
})

// The same crossing as another computer recorded it a moment later.
const theirs = (over: Partial<AlertEvent> = {}): AlertEvent => event('theirs', { price: 58.9, at: '2026-11-24T12:00:01.000Z', ...over })

const settled = () => new Promise<void>((done) => setTimeout(done, 0))

const telling = (
  over: {
    synced?: () => Promise<boolean>
    look?: () => Promise<boolean>
    history?: () => Promise<AlertEvent[]>
    // Whether Telegram takes what it is sent.
    takes?: boolean
  } = {},
) => {
  const sent: string[] = []
  const timers: { run: () => void; ms: number }[] = []
  // `told`: the alerts whose receipt was asked to be written.
  const box = { history: [] as AlertEvent[], looks: 0, compares: true, now: NOW, told: [] as string[] }
  const alerts = createTelegramAlerts({
    send: async (text) => {
      sent.push(text)
      return over.takes ?? true
    },
    told: async (alert) => {
      box.told.push(alert.id)
    },
    now: () => box.now,
    synced: over.synced ?? (async () => true),
    look:
      over.look ??
      (async () => {
        box.looks += 1
        return box.compares
      }),
    history: over.history ?? (async () => box.history),
    setTimer: (run, ms) => timers.push({ run, ms }),
  })
  const tell = async (...events: AlertEvent[]) => {
    alerts.tell(events)
    await settled()
  }
  // Runs the timers due by then, all of them when told nothing.
  const fire = async (by = Number.POSITIVE_INFINITY) => {
    const due = timers.filter((timer) => timer.ms <= by)
    due.forEach((timer) => timers.splice(timers.indexOf(timer), 1))
    due.forEach((timer) => timer.run())
    await settled()
  }
  // The look that decides, ten seconds after the alert.
  const decide = async () => {
    box.now = NOW + TELL_AFTER_MS
    await fire()
  }
  return { tell, fire, decide, sent, timers, box }
}

test('Should tell Telegram at once while this computer does not keep its settings in Drive', async () => {
  const { tell, sent, timers, box } = telling({ synced: async () => false })
  await tell(event('mine'))
  expect(sent).toEqual([alertMessage(event('mine'))])
  expect(timers).toEqual([])
  expect(box.looks).toBe(0)
})

test('Should wait, look at Drive and tell an alert whose record Drive kept', async () => {
  const { tell, fire, sent, timers, box } = telling()
  box.history = [event('mine')]
  await tell(event('mine'))
  expect(timers.map((timer) => timer.ms)).toEqual([PUBLISH_AFTER_MS, TELL_AFTER_MS])
  expect(box.looks).toBe(0)
  // A first look takes the record to Drive, and tells nothing yet.
  await fire(PUBLISH_AFTER_MS)
  expect(box.looks).toBe(1)
  expect(sent).toEqual([])
  await fire()
  expect(box.looks).toBe(2)
  expect(sent).toEqual([alertMessage(event('mine'))])
})

test.each([
  ['took', true, ['mine']],
  ['did not take', false, []],
])('Should write the receipt only after Telegram took the message, which here it %s', async (_name, takes, told) => {
  const { tell, decide, sent, box } = telling({ takes })
  box.history = [event('mine')]
  await tell(event('mine'))
  await decide()
  expect(sent).toHaveLength(1)
  expect(box.told).toEqual(told)
})

test('Should leave an alert whose record for the same chat already has a receipt', async () => {
  const { tell, decide, sent, timers, box } = telling()
  box.history = [theirs({ told: true })]
  await tell(event('mine'))
  await decide()
  expect(sent).toEqual([])
  expect(timers).toEqual([])
  expect(box.told).toEqual([])
})

test('Should leave an alert whose own record already has a receipt of its chat', async () => {
  const { tell, decide, sent, timers, box } = telling()
  box.history = [event('mine', { told: true })]
  await tell(event('mine'))
  await decide()
  expect(sent).toEqual([])
  expect(timers).toEqual([])
  expect(box.told).toEqual([])
})

test('Should tell an alert whose own record has a receipt of another chat', async () => {
  const { tell, decide, sent, box } = telling()
  box.history = [event('mine', { telegram: 'bbbbbbbbbbbb', told: true })]
  await tell(event('mine'))
  await decide()
  expect(sent).toEqual([alertMessage(event('mine'))])
})

test('Should look again once the other computer had time to tell it, and leave it when the receipt came', async () => {
  const { tell, decide, fire, sent, timers, box } = telling()
  box.history = [theirs()]
  await tell(event('mine'))
  await decide()
  expect(sent).toEqual([])
  // Counted from the other record, a second after this one.
  const wait = 1_000 + RECEIPT_WAIT_MS - TELL_AFTER_MS
  expect(timers.map((timer) => timer.ms)).toEqual([wait])
  await fire(wait - 1)
  expect(box.looks).toBe(2)
  box.history = [theirs({ told: true })]
  await fire()
  expect(box.looks).toBe(3)
  expect(sent).toEqual([])
  expect(timers).toEqual([])
})

test.each([
  ['no receipt came', (box: { compares: boolean }) => void box],
  ['the look fails', (box: { compares: boolean }) => void (box.compares = false)],
])('Should tell it after that second look, and write its own receipt, when %s', async (_name, then) => {
  const { tell, decide, fire, sent, timers, box } = telling()
  box.history = [theirs()]
  await tell(event('mine'))
  await decide()
  then(box)
  await fire()
  expect(sent).toEqual([alertMessage(event('mine'))])
  expect(box.told).toEqual(['mine'])
  expect(timers).toEqual([])
})

test('Should tell it after that second look when the receipt is for another chat', async () => {
  const { tell, decide, fire, sent, box } = telling()
  box.history = [theirs()]
  await tell(event('mine'))
  await decide()
  box.history = [theirs({ telegram: 'bbbbbbbbbbbb', told: true })]
  await fire()
  expect(sent).toEqual([alertMessage(event('mine'))])
})

test('Should tell it after that second look when the history cannot be read', async () => {
  let reads = 0
  const { tell, decide, fire, sent } = telling({
    history: async () => {
      if ((reads += 1) > 1) throw new Error('broken')
      return [theirs()]
    },
  })
  await tell(event('mine'))
  await decide()
  await fire()
  expect(sent).toEqual([alertMessage(event('mine'))])
})

test.each([
  ['a minute earlier', -60_000, RECEIPT_WAIT_MS - TELL_AFTER_MS],
  ['forty seconds later', 40_000, 40_000 + RECEIPT_WAIT_MS - TELL_AFTER_MS],
  ['two minutes later, as far as two records of one crossing go', 120_000, 120_000 + RECEIPT_WAIT_MS - TELL_AFTER_MS],
])('Should count that wait from the later of the two alerts, the other one %s', async (_name, later, wait) => {
  const { tell, decide, timers, box } = telling()
  box.history = [theirs({ at: new Date(NOW + later).toISOString() })]
  await tell(event('mine'))
  await decide()
  expect(timers.map((timer) => timer.ms)).toEqual([wait])
})

test('Should look again at once when that time has already passed', async () => {
  const { tell, fire, timers, box } = telling()
  box.history = [theirs()]
  await tell(event('mine'))
  box.now = NOW + 10 * 60_000
  await fire()
  expect(timers.map((timer) => timer.ms)).toEqual([0])
})

test.each([
  ['without a chat', [theirs({ telegram: undefined })]],
  ['for another chat', [theirs({ telegram: 'bbbbbbbbbbbb' })]],
  ['at another level', [theirs({ level: 70 })]],
  ['long before', [theirs({ at: '2026-11-24T11:00:00.000Z' })]],
  ['of more than two minutes later', [theirs({ at: '2026-11-24T13:00:00.000Z' })]],
  ['in no history left', []],
])('Should still tell an alert that is gone from the history, with another computer’s record %s', async (_name, history) => {
  const { tell, fire, sent, box } = telling()
  box.history = history
  await tell(event('mine'))
  await fire()
  expect(sent).toEqual([alertMessage(event('mine'))])
})

const broken = async (): Promise<never> => {
  throw new Error('broken')
}

test.each([
  ['Drive is not compared', { look: async () => false }],
  ['the look fails', { look: broken }],
  ['the history cannot be read', { history: broken }],
])('Should tell when %s', async (_name, over) => {
  const { tell, fire, sent, box } = telling(over)
  box.history = [theirs()]
  await tell(event('mine'))
  await fire()
  expect(sent).toEqual([alertMessage(event('mine'))])
})

test('Should tell at once when it cannot know whether this computer keeps its settings in Drive', async () => {
  const { tell, sent } = telling({ synced: broken })
  await tell(event('mine'))
  expect(sent).toEqual([alertMessage(event('mine'))])
})

test('Should tell nothing of alerts recorded without a chat', async () => {
  const { tell, fire, sent, timers } = telling()
  await tell(event('mine', { telegram: undefined }))
  await fire()
  expect(timers).toEqual([])
  expect(sent).toEqual([])
})

test('Should decide each alert of a batch on its own', async () => {
  const { tell, fire, sent, box } = telling()
  const pep = event('pep', { symbol: 'PEP' })
  box.history = [theirs(), pep]
  await tell(event('mine'), pep)
  await fire()
  expect(sent).toEqual([alertMessage(pep)])
})

// A computer whose settings hold these alerts.
const store = async (history: AlertEvent[]) => {
  const settings = createStateStore(createMemoryPorts().ports.files, () => new Date(NOW))
  await settings.save({ ...DEFAULT_STATE, alertHistory: history }, 1)
  const mark = markTold(settings)
  const receipts = async () => (await settings.read()).alertHistory.map((entry) => [entry.id, entry.told ?? false])
  return { mark, receipts }
}

const older = event('older', { at: '2026-11-24T11:00:00.000Z' })

test.each([
  ['its own record', event('mine')],
  ['the record that replaced it', theirs()],
  ['the record without a chat that replaced it', theirs({ telegram: undefined })],
])('Should write the receipt of an alert on %s', async (_name, record) => {
  const { mark, receipts } = await store([record, older])
  expect(await mark(event('mine'))).toBe(true)
  expect(await receipts()).toEqual([
    [record.id, true],
    ['older', false],
  ])
})

test.each([
  ['there is no record of it', [older]],
  ['its record already has one', [event('mine', { told: true })]],
  ['its record is that of another chat, which it did not reach', [theirs({ telegram: 'bbbbbbbbbbbb' })]],
])('Should write no receipt when %s', async (_name, history) => {
  const { mark } = await store(history)
  expect(await mark(event('mine'))).toBe(false)
})

test('Should write the receipts of several alerts told at once', async () => {
  const alerts = ['KO', 'PEP', 'IBM', 'MMM', 'DIS', 'CAT'].map((symbol) => event(symbol, { symbol }))
  const { mark, receipts } = await store(alerts)
  expect(await Promise.all(alerts.map(mark))).toEqual(alerts.map(() => true))
  expect(await receipts()).toEqual(alerts.map((alert) => [alert.id, true]))
})

test('Should say it wrote nothing when the receipt cannot be written', async () => {
  const mark = markTold({
    receipt: async () => {
      throw new Error('disk full')
    },
  })
  await expect(mark(event('mine'))).resolves.toBe(false)
})
