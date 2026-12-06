import { expect, test } from 'vitest'
import { translator } from '../../shared/i18n/translate'
import { STATE_FORMAT } from '../../shared/stateDoc'
import { repoStateText, richState } from '../../shared/stateSamples'
import { type AppState, DEFAULT_STATE } from '../../shared/types'
import { configFileName, configSummaryText, readConfig, serializeConfig, summaryOfConfig } from './configFile'

const INVALID = { kind: 'invalid' }

const state: AppState = {
  ...DEFAULT_STATE,
  rev: 9,
  theme: 'light',
  symbol: 'KO',
  timeframe: 'W',
  watchlists: [
    { id: 'a', name: 'Largo plazo', items: [{ symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' }] },
    { id: 'b', name: 'Vacía', items: [] },
  ],
  activeWatchlistId: 'b',
  indicators: {
    ...DEFAULT_STATE.indicators,
    volume: { visible: false, hidden: false },
    rsi: { visible: true, hidden: false, length: 21, showMa: false },
    sma: [{ id: 's1', length: 50, color: '#FF9800', width: 2 }],
  },
  chart: { type: 'line', scale: 'log', invert: true, cursor: 'magnet', currency: 'original' },
  lines: {
    KO: [
      {
        id: 'l1',
        pane: 'price',
        timeframe: 'W',
        p1: { date: '2026-11-02', value: 60 },
        p2: { date: '2026-11-20', value: 64 },
        color: '#F23645',
        width: 3,
        extendRight: true,
        pricedAt: '2026-11-21',
      },
    ],
  },
}

test('Should name the file after the day it is exported', () => {
  expect(configFileName('2026-11-24')).toBe('doji-config-2026-11-24.json')
})

test('Should write everything but the revision', () => {
  const { rev: _rev, ...content } = state
  expect(JSON.parse(serializeConfig(state))).toEqual(content)
})

test('Should read back what it wrote', () => {
  const { rev: _rev, ...content } = state
  expect(readConfig(serializeConfig(state))).toMatchObject({ kind: 'config', config: content })
})

test('Should read a copy of the file the server keeps', () => {
  const { rev: _rev, ...content } = state
  expect(readConfig(JSON.stringify({ ...state, savedOn: '2026-11-23' }))).toMatchObject({ kind: 'config', config: content })
})

test('Should refuse text that is not JSON', () => {
  expect(readConfig('')).toEqual(INVALID)
  expect(readConfig('{not json')).toEqual(INVALID)
})

test('Should refuse JSON that is not a configuration', () => {
  expect(readConfig('null')).toEqual(INVALID)
  expect(readConfig('[]')).toEqual(INVALID)
  expect(readConfig('"hola"')).toEqual(INVALID)
  expect(readConfig('{}')).toEqual(INVALID)
  expect(readConfig('{"watchlists":[]}')).toEqual(INVALID)
  expect(readConfig('{"lines":{}}')).toEqual(INVALID)
  expect(readConfig('{"watchlists":{},"lines":{}}')).toEqual(INVALID)
  expect(readConfig('{"watchlists":[],"lines":[]}')).toEqual(INVALID)
})

test('Should repair what is unusable in a configuration instead of refusing it', () => {
  const repaired = readConfig(
    JSON.stringify({
      theme: 'azul',
      watchlists: [{ id: 'a', name: 'Mía', items: [{ symbol: 'KO' }, { nombre: 'sin ticker' }] }],
      lines: { KO: [{ id: 'rota' }] },
    }),
  )
  expect(repaired).toMatchObject({
    kind: 'config',
    config: {
      theme: DEFAULT_STATE.theme,
      watchlists: [{ id: 'a', name: 'Mía', items: [{ symbol: 'KO', name: 'KO', exchange: '' }] }],
      activeWatchlistId: 'a',
      lines: {},
    },
  })
})

test('Should read the state.json of the repo doji whole', () => {
  const { rev: _rev, ...content } = richState()
  expect(readConfig(repoStateText())).toMatchObject({ kind: 'config', unread: [], config: content })
})

test('Should import a file of an earlier doji that still holds the market ticker, without a warning', () => {
  const ticker = { visible: true, items: [{ symbol: '^GSPC', name: 'S&P 500' }] }
  const read = readConfig(JSON.stringify({ ...JSON.parse(repoStateText()), ticker }))
  expect(read).toMatchObject({ kind: 'config', unread: [] })
  expect(read.kind === 'config' && 'ticker' in read.config).toBe(false)
})

test('Should refuse a file whose watchlists doji cannot read', () => {
  expect(readConfig('{"watchlists":[],"lines":{}}')).toEqual(INVALID)
  expect(readConfig('{"watchlists":[{}],"lines":{}}')).toEqual(INVALID)
})

test('Should refuse the settings of a newer doji', () => {
  const newer = { ...JSON.parse(repoStateText()), doji: { holds: STATE_FORMAT + 1 } }
  expect(readConfig(JSON.stringify(newer))).toEqual({ kind: 'newer' })
  const { watchlists: _watchlists, ...withoutLists } = newer
  expect(readConfig(JSON.stringify(withoutLists))).toEqual({ kind: 'newer' })
})

test('Should name what it cannot read of a state.json and keep what it can', () => {
  const file = JSON.parse(repoStateText())
  const broken = { ...file, lines: { KO: [...file.lines.KO, { id: 'rota' }] } }
  const read = readConfig(JSON.stringify(broken))
  expect(read.kind === 'config' && read.unread).toContain('lines')
  expect(read.kind === 'config' && read.config.lines.KO).toHaveLength(8)
  const nothingLeft = readConfig(JSON.stringify({ ...file, lines: { KO: [{ id: 'rota' }] } }))
  expect(nothingLeft).toMatchObject({ kind: 'config', config: { lines: {} } })
})

test('Should read the single list of an older doji state.json', () => {
  const read = readConfig(JSON.stringify({ watchlist: [{ symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' }], lines: {} }))
  expect(read).toMatchObject({ kind: 'config', config: { watchlists: [{ name: 'Watchlist', items: [{ symbol: 'KO' }] }] } })
})

const twoLists = (): AppState => {
  const rich = richState()
  const [first] = rich.watchlists
  return {
    ...rich,
    watchlists: [
      first,
      {
        id: 'b',
        name: 'Other',
        items: [
          { symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' },
          { symbol: 'MSFT', name: 'Microsoft', exchange: 'NASDAQ' },
        ],
      },
    ],
  }
}

test('Should count what a configuration holds', () => {
  expect(summaryOfConfig(twoLists())).toEqual({ lists: 2, symbols: 3, drawings: 8, alerts: 2, notes: 1, positions: 1 })
})

test('Should count only the indicator alerts that are armed', () => {
  const rich = richState()
  const disarmed = { ...rich, indicatorAlerts: { KO: [{ id: 'i', kind: 'rsi' as const, value: 30, armed: false }] } }
  expect(summaryOfConfig(disarmed).alerts).toBe(1)
})

test('Should not count the alert of a drawing the watcher never watches', () => {
  const rich = richState()
  const lines = { KO: rich.lines.KO.map((drawing) => (drawing.kind === 'hline' ? { ...drawing, pane: 'rsi' as const } : drawing)) }
  expect(summaryOfConfig({ ...rich, lines }).alerts).toBe(1)
})

test('Should write the counts, in the singular for one', () => {
  expect(configSummaryText(translator('en'), summaryOfConfig(twoLists()))).toBe('2 lists, 3 symbols, 8 drawings, 2 alerts, 1 note, 1 position')
  expect(configSummaryText(translator('en'), summaryOfConfig(DEFAULT_STATE))).toBe('1 list, 8 symbols, 0 drawings, 0 alerts, 0 notes, 0 positions')
})

test('Should write the counts in Spanish', () => {
  expect(configSummaryText(translator('es'), summaryOfConfig(twoLists()))).toBe('2 listas, 3 símbolos, 8 dibujos, 2 alertas, 1 nota, 1 posición')
})
