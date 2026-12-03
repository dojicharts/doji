import { expect, test } from 'vitest'
import { alertMessage } from '../../packages/core/alertMessage'
import { type PlannedIndicator, type PlannedLine, planOf } from '../../packages/core/alertPlan'
import { createAlertWatcher } from '../../packages/shared/alerts'
import { daysBetween, weekdaysBetween } from '../../packages/shared/dates'
import { createIndicatorWatcher, sessionDayOf, withLivePrice } from '../../packages/shared/indicatorAlerts'
import { DEFAULT_STATE, type AlertEvent, type Drawing, type IndicatorAlert, type SmaConfig } from '../../packages/shared/types'
import { noticeOf } from '../../packages/ui/hooks/useAlerts'
import cases from './alertCases.json' with { type: 'json' }

type Fire = { id: string; level: number; direction: 'up' | 'down' }

type LineCase = { name: string; symbol: string; drawings: Drawing[]; planned: PlannedLine[]; steps: { today: string; price: number; fires: Fire[] }[] }

type IndicatorCase = {
  name: string
  symbol: string
  daily: { closes: number[]; lastDay: string; timezone?: string; everyDay?: boolean }
  alerts: IndicatorAlert[]
  averages: SmaConfig[]
  planned: { indicators: PlannedIndicator[]; averages: { id: string; kind: 'sma' | 'ema'; length: number }[] }
  steps: { at: string; today: string; price: number; fires: Fire[] }[]
}

type TextCase = { name: string; event: AlertEvent; telegram: string; title: string; body: string }

const byId = (fires: Fire[]): Fire[] => [...fires].sort((a, b) => a.id.localeCompare(b.id))

const sameFires = (got: Fire[], want: Fire[]): void => {
  expect(byId(got).map(({ id, direction }) => ({ id, direction }))).toEqual(byId(want).map(({ id, direction }) => ({ id, direction })))
  byId(got).forEach((fire, index) => expect(fire.level).toBeCloseTo(byId(want)[index].level, 9))
}

test('Should count the days and the weekdays between two dates as the cases say', () => {
  cases.dates.forEach(([from, to, days, weekdays]) => {
    expect([daysBetween(from as string, to as string), weekdaysBetween(from as string, to as string)]).toEqual([days, weekdays])
  })
})

test('Should fire the lines of every case as the cases say, and plan them as written', () => {
  ;(cases.lines as unknown as LineCase[]).forEach((item) => {
    const planned = planOf({ ...DEFAULT_STATE, lines: { [item.symbol]: item.drawings } }, null).lines
    expect(planned, item.name).toEqual(item.planned)
    const watcher = createAlertWatcher()
    item.steps.forEach((step, index) => {
      const got = watcher
        .check({ [item.symbol]: item.drawings }, { [item.symbol]: step.price }, step.today)
        .map((hit) => ({ id: hit.drawingId, level: hit.level, direction: hit.direction }))
      try {
        sameFires(got, step.fires)
      } catch (error) {
        throw new Error(`${item.name}, step ${index}: ${(error as Error).message}`)
      }
    })
  })
})

test('Should fire the indicator alerts of every case as the cases say, and plan them as written', () => {
  ;(cases.indicators as unknown as IndicatorCase[]).forEach((item) => {
    const state = { ...DEFAULT_STATE, indicatorAlerts: { [item.symbol]: item.alerts }, indicators: { ...DEFAULT_STATE.indicators, sma: item.averages } }
    const plan = planOf(state, null)
    expect({ indicators: plan.indicators, averages: plan.averages }, item.name).toEqual(item.planned)
    const watcher = createIndicatorWatcher()
    item.steps.forEach((step, index) => {
      const session = sessionDayOf(item.daily.lastDay, item.daily.timezone, Date.parse(step.at), item.daily.everyDay ?? false)
      const live = withLivePrice(item.daily.closes, item.daily.lastDay, step.price, session)
      const got = watcher
        .check(item.symbol, item.alerts, live, item.averages, step.today)
        .map((hit) => ({ id: hit.alertId, level: hit.level, direction: hit.direction }))
      try {
        sameFires(got, step.fires)
      } catch (error) {
        throw new Error(`${item.name}, step ${index}: ${(error as Error).message}`)
      }
    })
  })
})

test('Should write the Telegram message and the notice of every case as the cases say', () => {
  ;(cases.texts as unknown as TextCase[]).forEach((item) => {
    expect(alertMessage(item.event), item.name).toBe(item.telegram)
    const notice = noticeOf(item.event)
    expect([notice.title, notice.body], item.name).toEqual([item.title, item.body])
  })
})
