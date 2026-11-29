import { expect, test } from 'vitest'
import { type AppState, DEFAULT_STATE, type Drawing } from '../../shared/types'
import { createReturnGuard, crossingsSet, linesSet } from './yahooReturn'

const line = (over: Partial<Drawing> = {}): Drawing =>
  ({ id: 'k', kind: 'hline', pane: 'price', timeframe: 'D', value: 100, color: '#FFFFFF', width: 1, pricedAt: '2020-01-01', alert: true, ...over }) as Drawing

const withLines = (...drawings: Drawing[]): AppState => ({ ...DEFAULT_STATE, lines: { KO: drawings } })

test('Should tell the lines armed or moved from those only touched in other ways', () => {
  const before = withLines(line())
  expect(linesSet(null, before)).toEqual([{ symbol: 'KO', id: 'k' }])
  expect(linesSet(before, withLines(line({ color: '#000000', width: 4, alertRepeat: true, alertFiredOn: '2026-11-24' } as Partial<Drawing>)))).toEqual([])
  expect(linesSet(before, withLines(line({ value: 101 } as Partial<Drawing>)))).toEqual([{ symbol: 'KO', id: 'k' }])
  expect(linesSet(withLines(line({ alert: undefined } as Partial<Drawing>)), before)).toEqual([{ symbol: 'KO', id: 'k' }])
  expect(linesSet(before, withLines(line({ alert: undefined } as Partial<Drawing>)))).toEqual([])
  const trend = (value: number) => line({ kind: undefined, p1: { date: '2026-11-01', value: 90 }, p2: { date: '2026-11-20', value }, extendRight: true } as Partial<Drawing>)
  expect(linesSet(withLines(trend(95)), withLines(trend(95)))).toEqual([])
  expect(linesSet(withLines(trend(95)), withLines(trend(96)))).toEqual([{ symbol: 'KO', id: 'k' }])
})

test('Should leave the day moves out of the alerts set anew', () => {
  const next: AppState = {
    ...DEFAULT_STATE,
    indicatorAlerts: {
      KO: [
        { id: 'm', kind: 'move', value: 3, armed: true },
        { id: 'r', kind: 'rsi', value: 30, armed: true },
        { id: 'off', kind: 'rsi', value: 70, armed: false },
      ],
    },
  }
  expect(crossingsSet(null, next)).toEqual([{ symbol: 'KO', id: 'r' }])
  expect(crossingsSet(next, next)).toEqual([])
})

test('Should hold the alerts set since the last new price of Yahoo, only once a backup has priced their symbol', () => {
  const guard = createReturnGuard()
  const held = (isNew: boolean, symbols = ['KO']) => [...guard.held(symbols, isNew)]
  guard.saved(null, withLines(line()))
  expect(held(false)).toEqual([])
  guard.backedUp('KO')
  expect(held(false, ['PEP'])).toEqual([])
  expect(held(false)).toEqual(['k'])
  expect(held(true, ['PEP', 'KO'])).toEqual(['k'])
  expect(held(true)).toEqual([])
  guard.saved(withLines(line()), withLines(line({ value: 101 } as Partial<Drawing>)))
  expect(held(true)).toEqual([])
  guard.backedUp('KO')
  expect(held(true)).toEqual([])
  guard.backedUp('KO')
  guard.saved(withLines(line()), withLines(line()))
  expect(held(true)).toEqual([])
})
