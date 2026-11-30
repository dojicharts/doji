import { expect, test } from 'vitest'
import type { AlertEvent, LiveTick } from '../../shared/types'
import { readAlerts, readTicks } from './messages'

const alert: AlertEvent = {
  id: 'a1',
  symbol: 'AAPL',
  level: 190.5,
  price: 190.62,
  direction: 'up',
  at: '2026-11-24T15:32:00.000Z',
  text: null,
}

const tick: LiveTick = { symbol: 'AAPL', price: 190, change: 1, changePercent: 0.5, time: 1, session: 'regular', volume: null }

test('Should read no alerts at all from a message that is not the text of a list', () => {
  expect(['not json', '{}', '"a1"', 'null', '', null, undefined, [alert]].map(readAlerts)).toEqual(Array.from({ length: 8 }, () => null))
})

test('Should leave out of a list what is not an alert', () => {
  const entries = [null, 3, {}, { ...alert, id: 7 }, { ...alert, level: '190' }, { ...alert, direction: 'sideways' }, alert]
  expect(readAlerts(JSON.stringify(entries))).toEqual([alert])
})

test('Should still give a list that holds no alert', () => {
  expect(readAlerts('[]')).toEqual([])
  expect(readAlerts('[1]')).toEqual([])
})

test('Should read the prices of a message and nothing else', () => {
  expect(readTicks(JSON.stringify([tick, { ...tick, price: '190' }, { ...tick, session: 'night' }, null]))).toEqual([tick])
  expect(['not json', '{}', null, [tick]].map(readTicks)).toEqual([[], [], [], []])
})
