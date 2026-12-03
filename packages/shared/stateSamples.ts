import { normalizeState } from './normalizeState'
import type { AppState } from './types'

// Settings with something of every kind, for the tests.
export const richState = (): AppState =>
  normalizeState({
    theme: 'light',
    symbol: 'KO',
    watchlists: [
      {
        id: 'a',
        name: 'Banks',
        icon: '🏦',
        items: [
          { symbol: 'SAN.MC', name: 'Santander', exchange: 'MCE' },
          { kind: 'section', id: 's', title: 'US' },
          { symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' },
        ],
      },
    ],
    activeWatchlistId: 'a',
    lines: {
      KO: [
        { kind: 'hline', id: 'h', pane: 'price', value: 60, alert: true, alertRepeat: true, text: 'R1', hidePrice: true, from: '2026-11-02' },
        { id: 't', pane: 'price', p1: { date: '2026-11-02', value: 1 }, p2: { date: '2026-11-20', value: 2 }, extendRight: true, arrow: true, opacity: 0.5, lineStyle: 'dashed', by: 'ai' },
        { kind: 'position', id: 'p', pane: 'price', side: 'long', p1: { date: '2026-11-02', value: 50 }, p2: { date: '2026-11-20', value: 50 }, stop: 45, target: 60, account: 1000, riskPercent: 1 },
        { kind: 'vline', id: 'v', pane: 'rsi', date: '2026-11-02', hidden: true },
        { kind: 'zone', id: 'z', pane: 'price', top: 3, bottom: 2, currency: 'EUR' },
        { kind: 'note', id: 'n', pane: 'price', p1: { date: '2026-11-02', value: 1 }, text: 'Note' },
        { kind: 'channel', id: 'c', pane: 'price', p1: { date: '2026-11-02', value: 1 }, p2: { date: '2026-11-20', value: 2 }, offset: 1 },
        { kind: 'rect', id: 'r', pane: 'price', p1: { date: '2026-11-02', value: 1 }, p2: { date: '2026-11-20', value: 2 } },
      ],
    },
    notes: { KO: 'thesis' },
    secondChart: 'W',
    watchlistSort: { column: 'rsi', direction: 'asc' },
    watchlistColumns: ['rsi', 'level'],
    holdings: { KO: { quantity: 2, price: 50 } },
    flags: { KO: 'red' },
    filters: [{ id: 'f', name: 'Cheap', scope: 'all', conditions: [{ field: 'rsi', op: 'below', value: 30 }] }],
    activeFilterId: 'f',
    indicators: { sma: [{ id: 'm', length: 50, color: '#FFFFFF', width: 2, kind: 'ema' }] },
    indicatorAlerts: { KO: [{ id: 'i', kind: 'average', value: 0, averageId: 'm', armed: true }] },
    lineLooks: { hline: { color: '#FFFFFF', width: 2, lineStyle: 'dashed', hidePrice: true } },
    alertHistory: [{ id: 'e', symbol: 'KO', level: 60, price: 61, direction: 'up', at: '2026-11-27T10:00:00.000Z', text: null, label: 'RSI 14 crosses 30' }],
  })

// The data/state.json a doji run from the repository leaves: the settings with what core's store adds.
export const repoStateText = (): string =>
  JSON.stringify({ ...richState(), rev: 57, savedOn: '2026-11-30', lineage: 'l-repo', doji: { holds: 1 } }, null, 2)
