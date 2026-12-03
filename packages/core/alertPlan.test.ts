import { expect, test } from 'vitest'
import { DEFAULT_STATE, type AppState, type Drawing, type IndicatorAlert } from '../shared/types'
import { planOf } from './alertPlan'

const base = { pane: 'price', timeframe: 'D', color: '#FFFFFF', width: 1, pricedAt: '2020-01-01' }

const level = (id: string, value: number, over: Record<string, unknown> = {}): Drawing => ({ ...base, id, kind: 'hline', value, alert: true, ...over }) as Drawing

const stateWith = (lines: Record<string, Drawing[]>, indicatorAlerts: Record<string, IndicatorAlert[]> = {}, sma = DEFAULT_STATE.indicators.sma): AppState => ({
  ...DEFAULT_STATE,
  lines,
  indicatorAlerts,
  indicators: { ...DEFAULT_STATE.indicators, sma },
})

test('Should plan only the lines with an alert on, and leave out the ones in euros', () => {
  const plan = planOf(
    stateWith({
      AAPL: [level('a', 10), level('b', 11, { alert: undefined }), level('c', 12, { currency: 'EUR' }), level('d', 13, { pane: 'rsi' })],
      MSFT: [level('e', 20)],
    }),
    null,
  )
  expect(plan.lines.map((line) => [line.symbol, line.id])).toEqual([
    ['AAPL', 'a'],
    ['MSFT', 'e'],
  ])
})

test('Should plan each kind of line with the fields that give its levels and its alert settings', () => {
  const trend = { ...base, id: 't', p1: { date: '2026-12-01', value: 1 }, p2: { date: '2026-12-02', value: 2 }, extendRight: true, alert: true, text: 'up' }
  const position = { ...base, id: 'p', kind: 'position', side: 'long', p1: { date: '2026-12-01', value: 5 }, p2: { date: '2026-12-02', value: 5 }, target: 9, stop: 3, alert: true }
  const plan = planOf(
    stateWith({
      AAPL: [
        level('h', 10, { from: '2026-12-01', alertRepeat: true, alertUntil: '2026-12-31', alertFiredOn: '2026-12-02', text: 'note' }),
        trend as Drawing,
        position as Drawing,
      ],
    }),
    '42',
  )
  expect(plan.chat).toBe('42')
  expect(plan.lines.map(({ place: _place, ...line }) => line)).toEqual([
    { symbol: 'AAPL', id: 'h', kind: 'hline', value: 10, from: '2026-12-01', repeat: true, until: '2026-12-31', firedOn: '2026-12-02', text: 'note' },
    { symbol: 'AAPL', id: 't', kind: 'trend', p1: { date: '2026-12-01', value: 1 }, p2: { date: '2026-12-02', value: 2 }, extendRight: true, repeat: false, text: 'up' },
    { symbol: 'AAPL', id: 'p', kind: 'position', p1: { date: '2026-12-01', value: 5 }, target: 9, stop: 3, repeat: false, text: null },
  ])
})

test('Should change the place of a line only when a field that places it changes', () => {
  const place = (drawing: Drawing): string => planOf(stateWith({ AAPL: [drawing] }), null).lines[0].place
  const original = level('a', 10)
  expect(place(level('a', 10, { color: '#000000', text: 'other', alertRepeat: true, alertFiredOn: '2026-12-01' }))).toBe(place(original))
  expect(place(level('a', 11))).not.toBe(place(original))
  expect(place(level('a', 10, { from: '2026-12-01' }))).not.toBe(place(original))
})

test('Should plan all the indicator alerts of a symbol that has one armed, with their labels', () => {
  const sma = [{ id: 's', length: 20, color: '#fff', width: 1 }, { id: 'unused', length: 50, color: '#fff', width: 1, kind: 'ema' as const }]
  const plan = planOf(
    stateWith(
      {},
      {
        AAPL: [
          { id: 'r', kind: 'rsi', value: 70, armed: true },
          { id: 'a', kind: 'average', value: 0, averageId: 's', armed: false },
          { id: 'm', kind: 'move', value: 3, armed: false },
        ],
        MSFT: [{ id: 'x', kind: 'rsi', value: 30, armed: false }],
      },
      sma,
    ),
    null,
  )
  expect(plan.indicators.map(({ place: _place, ...alert }) => alert)).toEqual([
    { symbol: 'AAPL', id: 'r', kind: 'rsi', value: 70, armed: true, label: 'RSI 14 crosses 70' },
    { symbol: 'AAPL', id: 'a', kind: 'average', value: 0, averageId: 's', armed: false, label: 'Price crosses SMA 20' },
    { symbol: 'AAPL', id: 'm', kind: 'move', value: 3, armed: false, label: 'Day move beyond 3%' },
  ])
  expect(plan.averages).toEqual([{ id: 's', kind: 'sma', length: 20 }])
})

test('Should change the place of an average alert when its average changes', () => {
  const alerts = { AAPL: [{ id: 'a', kind: 'average' as const, value: 0, averageId: 's', armed: true }] }
  const place = (length: number): string => planOf(stateWith({}, alerts, [{ id: 's', length, color: '#fff', width: 1 }]), null).indicators[0].place
  expect(place(20)).not.toBe(place(21))
  expect(place(20)).toBe(place(20))
})

test('Should plan nothing for settings with no alerts', () => {
  expect(planOf(DEFAULT_STATE, null)).toEqual({ chat: null, lines: [], indicators: [], averages: [] })
})
