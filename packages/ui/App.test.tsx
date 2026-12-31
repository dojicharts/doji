// The whole interface over a doji, through each of its two clients. Only the chart is left out: it needs a canvas.
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import spark from '../core/provider/__fixtures__/spark.json'
import { todayIso } from '../shared/dates'
import { type AppState, DEFAULT_STATE, type Drawing, type ExtendedQuote, type History, type HorizontalLine, type LiveTick, type Quote } from '../shared/types'
import { DojiProvider } from './api/DojiContext'
import type { DojiClient, EarningsCalendarAnswer, WatchMetricsAnswer } from './api/client'
import { App } from './App'
import { formatPercent, formatPrice } from './chart/format'
import { leaveFor } from './domain/leaveFor'
import { sharedHistoryStore } from './hooks/historyStore'
import { CONNECTIONS, type Connected, OVER_HTTP } from './test/connections'
import { BACKUP_KEY, FINNHUB_PRICE, GOOGLE_EMAIL, LOGO_PNG, LOGO_SYMBOL, TELEGRAM_TOKEN, UNKNOWN_SYMBOL, makeTestDoji } from './test/dojis'

vi.mock('./chart/ChartView', () => ({
  ChartView: ({
    history,
    lines,
    extended,
    live,
    onPickBar,
  }: {
    history: History
    lines: Drawing[]
    extended?: ExtendedQuote | null
    live?: { price: number } | null
    onPickBar?: (time: string) => void
  }) => (
    <>
      {onPickBar && <button onClick={() => onPickBar(history.bars.at(-2)?.time ?? '')}>pick a bar</button>}
      <span data-testid="last-bar">{history.bars.at(-1)?.time}</span>
      {live && <span data-testid="live-price">{live.price}</span>}
      <div>{`chart of ${history.info.symbol} · ${lines.filter((line) => 'alert' in line && line.alert).length} alerts`}</div>
      {extended && <output aria-label="extended price">{`${extended.session} ${formatPrice(extended.price)} ${formatPercent(extended.changePercent)}`}</output>}
    </>
  ),
}))

// The real logo, noting each time it is drawn: a row of the list draws its own once for each time it is rendered.
const drawn = vi.hoisted(() => [] as string[])
vi.mock('./components/SymbolLogo', async (original) => {
  const { SymbolLogo } = await original<typeof import('./components/SymbolLogo')>()
  return {
    SymbolLogo: (props: { symbol: string; size?: number }) => {
      drawn.push(props.symbol)
      return <SymbolLogo {...props} />
    },
  }
})

// jsdom goes nowhere.
vi.mock('./domain/leaveFor', () => ({ leaveFor: vi.fn() }))

const POLLED_PRICE = spark.spark.result[0].response[0].meta.regularMarketPrice

const list = (...symbols: string[]): Partial<AppState> => ({
  symbol: symbols[0],
  watchlists: [
    { id: 'mine', name: 'Mine', items: symbols.map((symbol) => ({ symbol, name: `${symbol} Inc.`, exchange: 'NASDAQ' })) },
  ],
  activeWatchlistId: 'mine',
})

const armedLine: HorizontalLine = {
  id: 'line',
  kind: 'hline',
  pane: 'price',
  timeframe: 'D',
  value: 150,
  color: '#2962FF',
  width: 2,
  pricedAt: '2026-11-23',
  alert: true,
}

const open: Connected[] = []

beforeAll(() => {
  // Room for a busy machine: each wait ends as soon as what it waits for is there.
  configure({ asyncUtilTimeout: 5000 })
})

afterEach(async () => {
  // The interface first, which closes what it holds open.
  cleanup()
  vi.restoreAllMocks()
  vi.mocked(leaveFor).mockClear()
  await Promise.all(open.splice(0).map((connection) => connection.close()))
  localStorage.clear()
})

// The row of the watchlist of a symbol, by the name kept with it.
const row = (name: string): HTMLElement => screen.getByTitle(name)

const bytesAt = async (address: string): Promise<number[]> => {
  const [, data] = /^data:image\/png;base64,(.*)$/.exec(address) ?? []
  if (data !== undefined) return [...atob(data)].map((letter) => letter.charCodeAt(0))
  const answer = await fetch(address)
  expect(answer.status).toBe(200)
  return [...new Uint8Array(await answer.arrayBuffer())]
}

const openSettingsOn = async (user: ReturnType<typeof userEvent.setup>, tab: string) => {
  await user.click(await screen.findByRole('button', { name: 'Settings' }))
  await user.click(screen.getByRole('tab', { name: tab }))
}

// The part of Google Drive in Settings, whose buttons the account in the bar has namesakes of.
const driveSettings = async () => within((await screen.findByText('Google Drive')).parentElement as HTMLElement)

describe.each(CONNECTIONS)('%s', (way, connect) => {
  // doji with some settings already kept, and the interface not yet open.
  const prepare = async (over: Partial<AppState> = {}, driveHolds?: AppState) => {
    const test = makeTestDoji({ driveHolds })
    await test.ask('PUT', '/api/state', { ...DEFAULT_STATE, ...over })
    const connection = await connect(test.doji)
    open.push(connection)
    const kept = async (): Promise<AppState> => JSON.parse((await test.platform.ports.files.readText('state.json')) ?? '')
    const show = (client: DojiClient = connection.client) =>
      render(
        <DojiProvider value={client}>
          <App />
        </DojiProvider>,
      )
    return { ...test, client: connection.client, kept, show, user: userEvent.setup() }
  }

  const setup = async (over: Partial<AppState> = {}) => {
    const test = await prepare(over)
    return { ...test, view: test.show() }
  }

  test('Should open with the kept settings and their prices', async () => {
    await setup(list('KO', 'PEP'))
    expect(await screen.findByText('chart of KO · 0 alerts')).toBeTruthy()
    await waitFor(() => expect(row('PEP Inc.').textContent).toContain(formatPrice(POLLED_PRICE, 'PEP')))
    expect(row('KO Inc.').getAttribute('aria-current')).toBe('true')
    await waitFor(() => expect(document.title).toContain(`KO ${formatPrice(POLLED_PRICE, 'KO')}`))
  })

  test('Should label a saved history once above both charts even if its date is unreadable', async () => {
    const symbol = 'SAVED'
    const test = await prepare({ ...list(symbol), secondChart: 'W' })
    const data = await test.client.getHistory('AAPL')
    const saved = { ...data, info: { ...data.info, symbol }, stale: true, fetchedAt: 'unreadable' }
    test.show({ ...test.client, getHistory: async () => saved })
    const notice = await screen.findByText('Saved data: no connection to the source')
    expect(notice.getAttribute('role')).toBe('status')
    expect(screen.getAllByText('chart of SAVED · 0 alerts')).toHaveLength(2)
  })

  test('Should withhold a delayed poll in the loading message and title when the saved trade is newer', async () => {
    const symbol = 'OLDER'
    const trade = Date.parse('2026-11-23T17:00:00Z')
    const test = await prepare(list('AAPL', symbol))
    const data = await test.client.getHistory('AAPL')
    const bar = { time: '2026-11-23', open: 880, high: 900, low: 870, close: 890.12, volume: 1 }
    const saved = { ...data, info: { ...data.info, symbol }, bars: [bar], tradedAt: trade, fetchedAt: new Date(Date.now() - 20_000).toISOString() }
    sharedHistoryStore.keep(symbol, saved)
    let deliver: (history: History) => void = () => undefined
    const held = new Promise<History>((resolve) => {
      deliver = resolve
    })
    test.show({
      ...test.client,
      getHistory: (wanted) => wanted === symbol ? held : test.client.getHistory(wanted),
      getQuotes: async () => [{ symbol, price: 895.34, time: trade - 60_000, timezone: 'UTC', change: 1, changePercent: 1 }],
    })
    await screen.findByText('chart of AAPL · 0 alerts')
    await waitFor(() => expect(row('OLDER Inc.').textContent).toContain('895.34'))
    await test.user.click(row('OLDER Inc.'))
    expect(screen.getByText('Loading OLDER…').textContent).toBe('Loading OLDER…')
    expect(document.title).toBe(symbol)
    deliver({ ...saved, fetchedAt: new Date().toISOString() })
    await screen.findByText('chart of OLDER · 0 alerts')
    expect(document.title).toContain('OLDER 890.12')
  })

  test('Should show the newer close in the selected row and tab before the first poll identifies the session', async () => {
    const symbol = way === OVER_HTTP ? 'FIRST' : 'EARLY'
    const test = await prepare(list('AAPL', symbol))
    const data = await test.client.getHistory('AAPL')
    const tradedAt = Date.parse('2026-11-23T18:00:00Z')
    const bar = { time: '2026-11-23', open: 880, high: 900, low: 870, close: 890.12, volume: 1 }
    const bars = [{ ...bar, time: '2026-11-20', close: 880 }, bar]
    const saved = { ...data, info: { ...data.info, symbol }, bars, tradedAt, timezone: undefined, fetchedAt: new Date().toISOString() }
    sharedHistoryStore.keep(symbol, saved)
    let send: (ticks: LiveTick[]) => void = () => undefined
    let respond: (history: History) => void = () => undefined
    let poll: (quotes: Quote[]) => void = () => undefined
    const held = new Promise<History>((resolve) => { respond = resolve })
    const quotes = new Promise<Quote[]>((resolve) => { poll = resolve })
    test.show({
      ...test.client,
      getHistory: (wanted) => wanted === symbol ? held : test.client.getHistory(wanted),
      getQuotes: () => quotes,
      openTicks: (_symbols, onTicks) => {
        send = onTicks
        return () => undefined
      },
    })
    await screen.findByText('chart of AAPL · 0 alerts')
    const tick: LiveTick = { symbol, price: 895.34, change: 5.22, changePercent: 0.59, session: 'regular', time: tradedAt - 60_000, volume: null }
    act(() => send([tick]))
    const target = row(`${symbol} Inc.`)
    expect(target.textContent).toContain('895.34')
    await test.user.click(target)
    const checkPrice = () => {
      expect(target.textContent).toContain('890.12—')
      expect(target.textContent).not.toContain('%')
      expect(document.title).toBe(`${symbol} 890.12`)
    }
    checkPrice()
    await act(async () => respond({ ...saved, fetchedAt: new Date().toISOString() }))
    checkPrice()
    await act(async () => poll([{ symbol, price: 895.34, time: tick.time, change: 1, changePercent: 0.11, timezone: 'America/New_York' }]))
    expect(target.textContent).toContain('890.12−0.47%')
    expect(document.title).toBe(`${symbol} 890.12 ▼ −0.47%`)
    act(() => send([{ ...tick, time: tradedAt + 1, price: 900 }]))
    expect(target.textContent).toContain('900.00')
    expect(document.title).toContain(`${symbol} 900.00 ▲`)
  })

  test('Should show only the selected price until its chart arrives, including a tick during the wait', async () => {
    const symbol = way === OVER_HTTP ? 'SWITCH' : 'MOVE'
    const test = await prepare(list('AAPL', symbol))
    const time = Date.parse('2026-11-23T17:00:00Z')
    let ticks: (values: LiveTick[]) => void = () => undefined
    let deliver: (history: History) => void = () => undefined
    const pending = new Promise<History>((resolve) => {
      deliver = resolve
    })
    test.show({
      ...test.client,
      getHistory: (asked) => (asked === symbol ? pending : test.client.getHistory(asked)),
      getQuotes: async () => [{ symbol, price: 890.12, change: 1, changePercent: 1, time, timezone: 'UTC' }],
      openTicks: (_symbols, onTicks) => {
        ticks = onTicks
        return () => undefined
      },
    })
    await screen.findByText('chart of AAPL · 0 alerts')
    await waitFor(() => expect(row(`${symbol} Inc.`).textContent).toContain('890.12'))
    await test.user.click(row(`${symbol} Inc.`))
    expect(row(`${symbol} Inc.`).getAttribute('aria-current')).toBe('true')
    expect(screen.queryByText(/chart of/)).toBeNull()
    expect(screen.getByText(`Loading ${symbol}…`).textContent).toContain('890.12')
    expect(document.title).toContain(`${symbol} 890.12`)
    act(() => ticks([{ symbol, price: 895, change: 0, changePercent: 0, session: 'regular', time: time + 1, volume: null }]))
    expect(document.title).toContain(`${symbol} 895.00`)
    expect(screen.getByText(`Loading ${symbol}…`).textContent).toContain('895.00')
    const data = await test.client.getHistory('AAPL')
    deliver({ ...data, info: { ...data.info, symbol }, tradedAt: time })
    expect(await screen.findByText(`chart of ${symbol} · 0 alerts`)).toBeTruthy()
    expect(document.title).toContain(`${symbol} 895.00`)
  })

  test('Should keep sorted rows still until the same header is clicked and restore the sort after changing lists', async () => {
    const saved: AppState = {
      ...DEFAULT_STATE,
      ...list('AAPL', 'KO', 'PEP'),
      watchlistSort: { column: 'change', direction: 'desc' },
      watchlists: [
        { id: 'mine', name: 'Mine', items: ['AAPL', 'KO', 'PEP'].map((symbol) => ({ symbol, name: `${symbol} Inc.`, exchange: 'NASDAQ' })) },
        { id: 'other', name: 'Other', items: ['KO', 'MSFT'].map((symbol) => ({ symbol, name: `${symbol} Inc.`, exchange: 'NASDAQ' })) },
      ],
    }
    const prepared = await prepare(saved)
    const changeBySymbol: Record<string, number> = { AAPL: 1, KO: 2, PEP: 3, MSFT: 4 }
    let holdQuotes = false
    const pendingQuotes: ((quotes: Quote[]) => void)[] = []
    let receiveTicks: ((ticks: LiveTick[]) => void) | null = null
    const deterministicQuotes = (symbols: string[]): Promise<Quote[]> => {
      const quotes = symbols.map((symbol) => ({ symbol, price: 100, change: 0, changePercent: changeBySymbol[symbol] ?? 0 }))
      return holdQuotes ? new Promise((resolve) => pendingQuotes.push(resolve)) : Promise.resolve(quotes)
    }
    const client = {
      ...prepared.client,
      getQuotes: deterministicQuotes,
      openTicks: (_symbols: string[], onTicks: (ticks: LiveTick[]) => void) => {
        receiveTicks = onTicks
        return () => { receiveTicks = null }
      },
    }
    prepared.show(client)
    const { user, kept } = prepared
    const shown = () => [...document.querySelectorAll('aside button[title]')]
      .map((element) => (element as HTMLElement).title)
      .filter((title) => title.endsWith('Inc.'))
    const header = await screen.findByRole('button', { name: /Sort by Chg%/ })
    await waitFor(() => expect(shown()).toHaveLength(3))
    await waitFor(() => expect(shown()).toEqual(['PEP Inc.', 'KO Inc.', 'AAPL Inc.']))
    expect(header.getAttribute('aria-label')).toBe('Sort by Chg%, highest first')

    expect(row('PEP Inc.').textContent).toContain('3.00%')
    const frozenOrder = shown()
    const oldKoRow = row('KO Inc.').textContent
    await act(async () => receiveTicks?.([{ symbol: 'KO', price: 150, change: 50, changePercent: 8, time: Date.now(), session: 'regular', volume: null }]))
    await waitFor(() => expect(row('KO Inc.').textContent).not.toBe(oldKoRow))
    expect(shown()).toEqual(frozenOrder)
    expect(header.getAttribute('aria-label')).toBe('Sort by Chg%, highest first')
    await user.click(header)
    await waitFor(() => expect(shown()).toEqual(['KO Inc.', 'PEP Inc.', 'AAPL Inc.']))
    expect(header.getAttribute('aria-label')).toBe('Sort by Chg%, highest first')
    await user.click(header)
    await waitFor(() => expect(shown()).toEqual(['AAPL Inc.', 'PEP Inc.', 'KO Inc.']))
    expect(header.getAttribute('aria-label')).toBe('Sort by Chg%, lowest first')
    await user.click(header)
    await waitFor(() => expect(shown()).toEqual(['AAPL Inc.', 'KO Inc.', 'PEP Inc.']))
    expect(header.getAttribute('aria-label')).toBe('Sort by Chg%')
    await user.click(header)
    await waitFor(() => expect(shown()).toEqual(['KO Inc.', 'PEP Inc.', 'AAPL Inc.']))
    expect(header.getAttribute('aria-label')).toBe('Sort by Chg%, highest first')
    await waitFor(async () => expect((await kept()).watchlistSort).toEqual({ column: 'change', direction: 'desc' }))

    holdQuotes = true
    await user.click(screen.getByRole('button', { name: /watchlists/i }))
    await user.click(screen.getByText('Other'))
    await waitFor(() => expect(shown().slice().sort()).toEqual(['KO Inc.', 'MSFT Inc.']))
    expect(shown()).toEqual(['KO Inc.', 'MSFT Inc.'])
    expect(await screen.findByText('chart of AAPL · 0 alerts')).toBeTruthy()
    await waitFor(() => expect(pendingQuotes.length).toBeGreaterThan(0))
    expect(shown()).toEqual(['KO Inc.', 'MSFT Inc.'])
    holdQuotes = false
    pendingQuotes.splice(0).forEach((resolve) => resolve([
      { symbol: 'KO', price: 100, change: 0, changePercent: 2 },
      { symbol: 'MSFT', price: 100, change: 0, changePercent: 4 },
      { symbol: 'AAPL', price: 100, change: 0, changePercent: 1 },
    ]))
    await waitFor(() => expect(shown()).toEqual(['MSFT Inc.', 'KO Inc.']))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sort by Chg%, highest first' })).toBeTruthy())
  }, 15_000)

  test('Should render again only the row of the symbol that has a new live price', async () => {
    const prepared = await prepare(list('AAPL', 'KO', 'PEP'))
    let receiveTicks: ((ticks: LiveTick[]) => void) | null = null
    prepared.show({
      ...prepared.client,
      getQuotes: async (symbols: string[]): Promise<Quote[]> => symbols.map((symbol) => ({ symbol, price: 100, change: 0, changePercent: 0 })),
      openTicks: (_symbols: string[], onTicks: (ticks: LiveTick[]) => void) => {
        receiveTicks = onTicks
        return () => {
          receiveTicks = null
        }
      },
    })
    await waitFor(() => expect(row('PEP Inc.').textContent).toContain('100.00'))
    await waitFor(() => expect(receiveTicks).not.toBeNull())
    await screen.findByText('chart of AAPL · 0 alerts')

    drawn.length = 0
    await act(async () => receiveTicks?.([{ symbol: 'KO', price: 150, change: 50, changePercent: 50, time: Date.now(), session: 'regular', volume: null }]))
    await waitFor(() => expect(row('KO Inc.').textContent).toContain('150.00'))

    expect(drawn).toEqual(['KO'])
  })

  test('Should give the chart the extended price of its symbol, moving with the Ext column while the sorted rows stay still', async () => {
    const prepared = await prepare({ ...list('AAPL', 'KO', 'PEP'), watchlistSort: { column: 'ext', direction: 'desc' } })
    const extendedBySymbol: Record<string, ExtendedQuote> = {
      AAPL: { session: 'pre', price: 101, changePercent: 1 },
      KO: { session: 'pre', price: 103, changePercent: 3 },
      PEP: { session: 'pre', price: 102, changePercent: 2 },
    }
    let receiveTicks: ((ticks: LiveTick[]) => void) | null = null
    prepared.show({
      ...prepared.client,
      getQuotes: async (symbols: string[]): Promise<Quote[]> =>
        symbols.map((symbol) => ({ symbol, price: 100, change: 0, changePercent: 0, extended: extendedBySymbol[symbol] ?? null })),
      openTicks: (_symbols: string[], onTicks: (ticks: LiveTick[]) => void) => {
        receiveTicks = onTicks
        return () => {
          receiveTicks = null
        }
      },
    })
    const tick = async (session: LiveTick['session'], price: number) =>
      act(async () => receiveTicks?.([{ symbol: 'AAPL', price, change: 0, changePercent: 0, time: Date.now(), session, volume: null }]))
    const chart = () => screen.queryByRole('status', { name: 'extended price' })?.textContent ?? null
    const ext = () => row('AAPL Inc.').children[3].textContent

    await waitFor(() => expect(sequence()).toBe('KO PEP AAPL'))
    await waitFor(() => expect(chart()).toBe('pre 101.00 +1.00%'))
    expect(ext()).toBe('+1.00%')

    await tick('pre', 110)
    await waitFor(() => expect(chart()).toBe('pre 110.00 +10.00%'))
    expect(ext()).toBe('+10.00%')
    expect(sequence()).toBe('KO PEP AAPL')

    await tick('regular', 110)
    await waitFor(() => expect(chart()).toBeNull())
    expect(ext()).toBe('—')
    expect(sequence()).toBe('KO PEP AAPL')

    await prepared.user.click(row('KO Inc.'))
    expect(await screen.findByText('chart of KO · 0 alerts')).toBeTruthy()
    await waitFor(() => expect(chart()).toBe('pre 103.00 +3.00%'))
  }, 15_000)

  // The chart of AAPL, with a price before the open 1 % over its close.
  const extendedChart = async (over: Partial<AppState>, client: (given: DojiClient) => Partial<DojiClient> = () => ({})) => {
    const test = await prepare({ ...list('AAPL'), ...over })
    test.show({
      ...test.client,
      getQuotes: async (symbols: string[]): Promise<Quote[]> =>
        symbols.map((symbol) => ({ symbol, price: 100, change: 0, changePercent: 0, extended: { session: 'pre', price: 101, changePercent: 1 } })),
      ...client(test.client),
    })
    return { ...test, chart: () => screen.queryByRole('status', { name: 'extended price' })?.textContent ?? null }
  }

  test('Should step through replay when the next session opens and wait for its bars on exit', async () => {
    const test = await prepare(list('AAPL'))
    let send: (ticks: LiveTick[]) => void = () => undefined
    const data = await test.client.getHistory('AAPL')
    const bars = ['2026-11-19', '2026-11-20', '2026-11-23'].map((time) => ({ ...data.bars[0], time, close: 3 }))
    const tradedAt = Date.parse('2026-11-23T21:00:00Z')
    test.show({
      ...test.client,
      getHistory: async () => ({ ...data, bars, tradedAt, timezone: 'America/New_York' }),
      getQuotes: async () => [],
      openTicks: (_symbols, onTicks) => {
        send = onTicks
        return () => undefined
      },
    })
    await screen.findByText('chart of AAPL · 0 alerts')
    await test.user.click(screen.getByRole('button', { name: 'Replay' }))
    await test.user.click(await screen.findByRole('button', { name: 'pick a bar' }))
    expect(screen.getByTestId('last-bar').textContent).toBe('2026-11-20')
    act(() => send([{ symbol: 'AAPL', price: 9, time: tradedAt + 86_400_000, session: 'regular', volume: null, change: 6, changePercent: 200 }]))
    expect(screen.getByTestId('last-bar').textContent).toBe('2026-11-20')
    expect(screen.queryByTestId('live-price')).toBeNull()
    await test.user.click(screen.getByRole('button', { name: 'Step forward' }))
    expect(screen.getByTestId('last-bar').textContent).toBe('2026-11-23')
    await test.user.click(screen.getByRole('button', { name: 'Exit replay' }))
    expect(screen.queryByTestId('last-bar')).toBeNull()
    expect(screen.getByText('Loading AAPL…').textContent).toContain('9.00')
  }, 15_000)

  test('Should keep the extended price off the chart while replaying, and give it back on leaving', async () => {
    const { user, chart } = await extendedChart({})
    await waitFor(() => expect(chart()).toBe('pre 101.00 +1.00%'))
    await user.click(screen.getByRole('button', { name: 'Replay' }))
    expect(chart()).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'pick a bar' }))
    expect(await screen.findByRole('button', { name: 'Exit replay' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'pick a bar' })).toBeNull()
    expect(chart()).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Exit replay' }))
    await waitFor(() => expect(chart()).toBe('pre 101.00 +1.00%'))
  }, 15_000)

  test('Should give a chart in euros the extended price converted, with the same percent', async () => {
    const { chart } = await extendedChart({ chart: { ...DEFAULT_STATE.chart, currency: 'EUR' } }, (given) => ({
      getHistory: async (symbol: string): Promise<History> => {
        const history = await given.getHistory('AAPL')
        const rate = { time: '2000-01-03', open: 1.25, high: 1.25, low: 1.25, close: 1.25, volume: 0 }
        return symbol === 'EURUSD=X' ? { ...history, info: { ...history.info, symbol }, bars: [rate] } : { ...history, currency: 'USD' }
      },
    }))
    await waitFor(() => expect(chart()).toBe('pre 80.80 +1.00%'))
    expect(row('AAPL Inc.').children[3].textContent).toBe('+1.00%')
  }, 15_000)

  // doji whose polled prices are those of `changes`, the change of the day of each symbol over a close of 100. The chart's
  // symbol takes its price from its history too, so the tests that sort keep it out of their lists.
  const priced = async (over: Partial<AppState>, changes: Record<string, number>, client: Partial<DojiClient> = {}) => {
    const test = await prepare(over)
    const getQuotes = vi.fn(async (symbols: string[]): Promise<Quote[]> =>
      symbols.map((symbol) => {
        const change = changes[symbol] ?? 0
        return { symbol, price: 100 + change, change, changePercent: change }
      }),
    )
    test.show({ ...test.client, getQuotes, ...client })
    return { ...test, getQuotes }
  }

  // The rows of the list from the top, the sections among them.
  const sequence = (): string =>
    [...document.querySelectorAll('aside li button[aria-label^="Remove "]')]
      .map((remove) => (remove.getAttribute('aria-label') ?? '').replace(/^Remove section (.*)$/, '[$1]').replace('Remove ', ''))
      .join(' ')

  const listed = (...symbols: string[]) => symbols.map((symbol) => ({ symbol, name: `${symbol} Inc.`, exchange: 'NYSE' }))

  const rows = (expected: string) => waitFor(() => expect(sequence()).toBe(expected))

  // Filtered over every watchlist, the rows have no button to remove them.
  const titles = (): string =>
    [...document.querySelectorAll('aside li button[title$="Inc."]')].map((found) => found.getAttribute('title')?.replace(' Inc.', '')).join(' ')

  const measured = (rsi: number) => ({ rsi, fromHighPercent: -1, volumeRatio: 1, level: null, changePercent: 0, vsSma50Percent: 0, vsSma200Percent: 0 })

  const measuring =
    (strengths: Record<string, number>): DojiClient['getWatchMetrics'] =>
    async (symbols) => ({ metrics: Object.fromEntries(symbols.map((symbol) => [symbol, measured(strengths[symbol] ?? 0)])), pending: 0 })

  // Answers that wait until the test gives them, in the order they were asked for.
  const held = <Answer,>() => {
    const asked: ((answer: Answer) => void)[] = []
    return { asked, ask: () => new Promise<Answer>((resolve) => asked.push(resolve)) }
  }

  const inDays = (days: number): string => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

  const reporting = (days: Record<string, number>): EarningsCalendarAnswer['earnings'] =>
    Object.fromEntries(Object.entries(days).map(([symbol, ahead]) => [symbol, { past: [], next: inDays(ahead), nextIsEstimate: false }]))

  // A new price over the live channel, which reopens as the symbols change. The polled one follows once it is seen.
  const livePrice = async (quote: (symbol: string, price: number) => void, changes: Record<string, number>, symbol: string, change: number) => {
    await waitFor(() => {
      quote(symbol, 100 + change)
      const shown = screen.getByRole('button', { name: `Remove ${symbol}` }).closest('li')?.textContent
      expect(shown).toContain((100 + change).toFixed(2))
      expect(shown).toContain(`${change.toFixed(2)}%`)
    })
    changes[symbol] = change
  }

  const applyFilter = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await user.click(screen.getByRole('menuitemradio', { name }))
  }

  test('Should keep prices coming, and the rows in place, while the list is filtered, changed and swapped', async () => {
    const changes: Record<string, number> = { KO: 1, PEP: 2, MSFT: 3, NVDA: 4, APLE: 0, IBM: 5 }
    const { user, quote } = await priced(
      {
        symbol: 'AAPL',
        watchlists: [
          { id: 'mine', name: 'Mine', items: [...listed('KO', 'PEP'), { kind: 'section', id: 'tech', title: 'Tech' }, ...listed('MSFT', 'NVDA')] },
          { id: 'other', name: 'Other', items: listed('IBM', 'KO') },
        ],
        activeWatchlistId: 'mine',
        watchlistSort: { column: 'change', direction: 'desc' },
        flags: { MSFT: 'red' },
      },
      changes,
    )
    const live = (symbol: string, change: number) => livePrice(quote, changes, symbol, change)
    const toggleOnlyFlagged = async () => {
      await user.click(screen.getByRole('button', { name: 'Columns' }))
      await user.click(screen.getByRole('checkbox', { name: 'Only flagged symbols' }))
      await user.keyboard('{Escape}')
    }
    const open = async (name: string) => {
      await user.click(screen.getByRole('button', { name: 'Watchlists' }))
      await user.click(screen.getByText(name))
    }

    await rows('PEP KO [Tech] NVDA MSFT')
    await live('KO', 8)
    expect(sequence()).toBe('PEP KO [Tech] NVDA MSFT')

    await toggleOnlyFlagged()
    await rows('[Tech] MSFT')
    await live('MSFT', 6)
    await toggleOnlyFlagged()
    await rows('PEP KO [Tech] NVDA MSFT')

    await user.click(screen.getByRole('button', { name: 'Remove PEP' }))
    await rows('KO [Tech] NVDA MSFT')
    await live('MSFT', 9)
    expect(sequence()).toBe('KO [Tech] NVDA MSFT')

    await user.click(screen.getByRole('button', { name: 'Add symbol' }))
    await user.type(screen.getByPlaceholderText('Search symbol or company'), 'apple')
    await user.click(await screen.findByRole('option', { name: /APLE/ }))
    await user.keyboard('{Escape}')
    await rows('KO [Tech] NVDA MSFT APLE')
    await live('APLE', 20)
    expect(sequence()).toBe('KO [Tech] NVDA MSFT APLE')

    await user.click(screen.getByRole('button', { name: 'Sort by Chg%, highest first' }))
    await rows('KO [Tech] APLE MSFT NVDA')
    expect(screen.getByRole('button', { name: 'Sort by Chg%, highest first' })).toBeTruthy()

    await open('Other')
    await rows('KO IBM')
    await live('IBM', 30)
    expect(sequence()).toBe('KO IBM')
    changes.NVDA = 50
    await open('Mine')
    await rows('KO [Tech] NVDA APLE MSFT')
    await live('APLE', 60)
    expect(sequence()).toBe('KO [Tech] NVDA APLE MSFT')
  }, 30_000)

  test('Should wait for the rows of a filter over every watchlist before freezing their order', async () => {
    const metrics = held<WatchMetricsAnswer>()
    const { getQuotes } = await priced(
      {
        symbol: 'AAPL',
        watchlists: [
          { id: 'mine', name: 'Mine', items: listed('KO', 'PEP') },
          { id: 'other', name: 'Other', items: listed('MSFT', 'NVDA') },
        ],
        activeWatchlistId: 'mine',
        watchlistSort: { column: 'change', direction: 'desc' },
        filters: [{ id: 'weak', name: 'Weak', scope: 'all', conditions: [{ field: 'rsi', op: 'below', value: 50 }] }],
        activeFilterId: 'weak',
      },
      { KO: 1, PEP: 2, MSFT: 3, NVDA: 4 },
      { getWatchMetrics: metrics.ask },
    )
    // The prices of the list arrive while the filter still has no rows.
    await waitFor(() => expect(metrics.asked).toHaveLength(1))
    await waitFor(() => expect(getQuotes).toHaveBeenCalled())
    await act(async () => getQuotes.mock.results[0]?.value)
    await act(async () => metrics.asked[0]({ metrics: Object.fromEntries(['KO', 'PEP', 'MSFT', 'NVDA'].map((symbol) => [symbol, measured(30)])), pending: 0 }))
    await waitFor(() => expect(titles().split(' ')).toHaveLength(4))
    await waitFor(() => expect(screen.getByTitle('KO Inc.').textContent).toContain('101.00'))
    await waitFor(() => expect(screen.getByTitle('NVDA Inc.').textContent).toContain('104.00'))
    expect(titles()).toBe('NVDA MSFT PEP KO')
  }, 15_000)

  test('Should sort a filter over every watchlist again once it is edited', async () => {
    const { user } = await priced(
      {
        symbol: 'AAPL',
        watchlists: [
          { id: 'mine', name: 'Mine', items: listed('KO', 'PEP') },
          { id: 'other', name: 'Other', items: listed('MSFT', 'NVDA') },
        ],
        activeWatchlistId: 'mine',
        watchlistSort: { column: 'change', direction: 'desc' },
        filters: [{ id: 'weak', name: 'Weak', scope: 'all', conditions: [{ field: 'rsi', op: 'below', value: 30 }] }],
        activeFilterId: 'weak',
      },
      { KO: 1, PEP: 2, MSFT: 3, NVDA: 4 },
      { getWatchMetrics: measuring({ KO: 20, PEP: 20, MSFT: 40, NVDA: 40 }) },
    )
    await waitFor(() => expect(titles()).toBe('PEP KO'))
    await user.click(screen.getByRole('button', { name: 'Filter' }))
    await user.click(screen.getByRole('menuitem', { name: 'Edit filter' }))
    await user.clear(screen.getByLabelText('Value'))
    await user.type(screen.getByLabelText('Value'), '50')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByTitle('NVDA Inc.').textContent).toContain('104.00'))
    await waitFor(() => expect(titles()).toBe('NVDA MSFT PEP KO'))
  }, 15_000)

  test('Should wait for the days to earnings of every row of a filter over every watchlist before freezing their order', async () => {
    const calendar = held<EarningsCalendarAnswer>()
    const { getQuotes } = await priced(
      {
        symbol: 'AAPL',
        watchlists: [
          { id: 'mine', name: 'Mine', items: listed('KO', 'PEP') },
          { id: 'other', name: 'Other', items: listed('MSFT', 'NVDA') },
        ],
        activeWatchlistId: 'mine',
        watchlistSort: { column: 'change', direction: 'desc' },
        filters: [{ id: 'soon', name: 'Soon', scope: 'all', conditions: [{ field: 'earningsDays', op: 'below', value: 100 }] }],
        activeFilterId: 'soon',
      },
      { KO: 1, PEP: 2, MSFT: 3, NVDA: 4 },
      { getEarningsCalendar: calendar.ask },
    )
    await waitFor(() => expect(calendar.asked).toHaveLength(1))
    await waitFor(() => expect(getQuotes).toHaveBeenCalled())
    await act(async () => getQuotes.mock.results[0]?.value)
    await act(async () => calendar.asked[0]({ earnings: reporting({ KO: 30, PEP: 30, MSFT: 30, NVDA: 30 }), pending: 0 }))
    await waitFor(() => expect(screen.getByTitle('NVDA Inc.').textContent).toContain('104.00'))
    expect(titles()).toBe('NVDA MSFT PEP KO')
  }, 15_000)

  test('Should wait for the RSI of every row before freezing the order by it', async () => {
    const metrics = held<WatchMetricsAnswer>()
    await priced(
      {
        symbol: 'AAPL',
        watchlists: [{ id: 'mine', name: 'Mine', items: listed('KO', 'PEP', 'MSFT', 'NVDA') }],
        activeWatchlistId: 'mine',
        watchlistColumns: ['rsi'],
        watchlistSort: { column: 'rsi', direction: 'desc' },
      },
      {},
      { getWatchMetrics: metrics.ask },
    )
    await waitFor(() => expect(metrics.asked).toHaveLength(1))
    await act(async () => metrics.asked[0]({ metrics: { MSFT: measured(60) }, pending: 3 }))
    await rows('MSFT KO PEP NVDA')
    // It asks again a few seconds later, while the server says some are pending.
    await waitFor(() => expect(metrics.asked).toHaveLength(2))
    await act(async () => metrics.asked[1]({ metrics: { KO: measured(30), PEP: measured(40), MSFT: measured(60), NVDA: measured(70) }, pending: 0 }))
    await rows('NVDA MSFT PEP KO')
  }, 15_000)

  test('Should wait for the earnings dates of every row before freezing the order by them', async () => {
    const calendar = held<EarningsCalendarAnswer>()
    await priced(
      {
        symbol: 'AAPL',
        watchlists: [{ id: 'mine', name: 'Mine', items: listed('KO', 'PEP', 'MSFT', 'NVDA') }],
        activeWatchlistId: 'mine',
        watchlistColumns: ['earnings'],
        watchlistSort: { column: 'earnings', direction: 'asc' },
      },
      {},
      { getEarningsCalendar: calendar.ask },
    )
    await waitFor(() => expect(calendar.asked).toHaveLength(1))
    await act(async () => calendar.asked[0]({ earnings: reporting({ MSFT: 40 }), pending: 3 }))
    await rows('MSFT KO PEP NVDA')
    await waitFor(() => expect(calendar.asked).toHaveLength(2))
    await act(async () => calendar.asked[1]({ earnings: reporting({ KO: 30, PEP: 20, MSFT: 40, NVDA: 10 }), pending: 0 }))
    await rows('NVDA PEP KO MSFT')
  }, 15_000)

  test('Should keep the rows a saved filter hides in their places', async () => {
    const changes: Record<string, number> = { KO: 1, PEP: 2, MSFT: 3, NVDA: 4 }
    const { user, quote } = await priced(
      {
        symbol: 'AAPL',
        watchlists: [{ id: 'mine', name: 'Mine', items: listed('KO', 'PEP', 'MSFT', 'NVDA') }],
        activeWatchlistId: 'mine',
        watchlistSort: { column: 'change', direction: 'desc' },
        filters: [{ id: 'weak', name: 'Weak', scope: 'list', conditions: [{ field: 'rsi', op: 'below', value: 50 }] }],
        activeFilterId: 'weak',
      },
      changes,
      { getWatchMetrics: measuring({ KO: 20, PEP: 60, MSFT: 20, NVDA: 60 }) },
    )
    const clearFilter = async () => {
      await user.click(screen.getByRole('button', { name: 'Filter' }))
      await user.click(screen.getByRole('menuitem', { name: 'Clear filter' }))
    }
    await rows('MSFT KO')
    await clearFilter()
    await rows('NVDA MSFT PEP KO')

    // A click with the filter on places the hidden rows too.
    await applyFilter(user, 'Weak')
    await rows('MSFT KO')
    await livePrice(quote, changes, 'KO', 8)
    expect(sequence()).toBe('MSFT KO')
    await user.click(screen.getByRole('button', { name: 'Sort by Chg%, highest first' }))
    await rows('KO MSFT')
    await clearFilter()
    await rows('KO NVDA MSFT PEP')
  }, 15_000)

  test('Should open in Spanish when the system asks for it, and set the language of the page', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['es-ES', 'en'])
    await setup()
    expect(await screen.findByRole('button', { name: 'Ajustes' })).toBeTruthy()
    await waitFor(() => expect(document.documentElement.lang).toBe('es'))
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull()
  })

  test('Should open in the language kept in the settings, whatever the system asks for', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['es-ES'])
    await setup({ language: 'en' })
    expect(await screen.findByRole('button', { name: 'Settings' })).toBeTruthy()
    await waitFor(() => expect(document.documentElement.lang).toBe('en'))
  })

  test('Should open in English when the system asks for a language doji does not have', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['pt-BR'])
    await setup()
    expect(await screen.findByRole('button', { name: 'Settings' })).toBeTruthy()
    await waitFor(() => expect(document.documentElement.lang).toBe('en'))
  })

  test('Should change the language from Settings with no reload, and keep it', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US'])
    const { user, kept } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Settings' }))
    await user.click(screen.getByRole('radio', { name: 'Español' }))
    expect(await screen.findByRole('button', { name: 'Ajustes' })).toBeTruthy()
    await waitFor(() => expect(document.documentElement.lang).toBe('es'))
    await waitFor(async () => expect((await kept()).language).toBe('es'))
    await user.click(screen.getByRole('radio', { name: 'Del sistema (English)' }))
    expect(await screen.findByRole('button', { name: 'Settings' })).toBeTruthy()
    await waitFor(() => expect(document.documentElement.lang).toBe('en'))
    await waitFor(async () => expect((await kept()).language).toBe('system'))
  })

  test('Should tell the desktop app the texts of its menus and notification, again when the language changes', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US'])
    const test = await prepare()
    const menuTexts = vi.fn(async () => undefined)
    const texts = vi.fn(async () => undefined)
    const updates = { waiting: async () => null, onWaiting: () => () => undefined, restart: async () => undefined, texts }
    const desktop = { startAtLogin: { get: async () => false, set: async () => false }, menuTexts, updates }
    render(
      <DojiProvider value={{ ...test.client, desktop }}>
        <App />
      </DojiProvider>,
    )
    await waitFor(() => expect(menuTexts).toHaveBeenLastCalledWith({ open: 'Open doji', quit: 'Quit doji' }))
    expect(texts).toHaveBeenLastCalledWith({
      title: 'doji {version} is ready',
      installed: 'Restart doji to use it.',
      onQuit: 'It installs when you restart doji or quit it from its icon.',
      password: 'Your system will ask for your password.',
    })
    await test.user.click(await screen.findByRole('button', { name: 'Settings' }))
    await test.user.click(screen.getByRole('radio', { name: 'Español' }))
    await waitFor(() => expect(menuTexts).toHaveBeenLastCalledWith({ open: 'Abrir doji', quit: 'Salir de doji' }))
    expect(texts).toHaveBeenLastCalledWith({
      title: 'doji {version} está lista',
      installed: 'Reinicia doji para usarla.',
      onQuit: 'Se instala al reiniciar doji o al salir desde su icono.',
      password: 'Tu sistema te pedirá la contraseña.',
    })
  })

  test.each([
    ['a new version waits', '0.5.0', 1],
    ['none does', null, 0],
  ])('Should show the notice of the desktop app in the top bar only when %s', async (_name, version, shown) => {
    const test = await prepare()
    const waiting = vi.fn(async () => version)
    const restart = vi.fn(async () => undefined)
    const updates = {
      waiting,
      onWaiting: (hear: () => void) => {
        hear()
        return () => undefined
      },
      restart,
      texts: async () => undefined,
    }
    test.show({ ...test.client, desktop: { startAtLogin: { get: async () => false, set: async (on) => on }, menuTexts: async () => undefined, updates } })
    await screen.findByRole('button', { name: 'Settings' })
    await waitFor(() => expect(waiting).toHaveBeenCalled())
    await act(async () => undefined)
    expect(screen.queryAllByText('doji 0.5.0 is ready')).toHaveLength(shown)
    if (shown === 0) return
    await test.user.click(screen.getByRole('button', { name: 'Restart' }))
    expect(restart).toHaveBeenCalledTimes(1)
  })

  test('Should find a symbol, add it to the list and keep it', async () => {
    const { user, kept } = await setup()
    await user.click(await screen.findByRole('button', { name: 'Add symbol' }))
    await user.type(screen.getByPlaceholderText('Search symbol or company'), 'apple')
    await user.click(await screen.findByRole('option', { name: /APLE/ }))
    await user.keyboard('{Escape}')
    expect(row('Apple Hospitality REIT, Inc.')).toBeTruthy()
    await waitFor(async () => expect((await kept()).watchlists[0].items).toContainEqual(expect.objectContaining({ symbol: 'APLE' })))
  })

  test('Should reload the settings when someone else saved them in between', async () => {
    const { user, ask, kept } = await setup()
    await screen.findByText('chart of AAPL · 0 alerts')
    await user.click(screen.getByRole('tab', { name: 'Notes for AAPL' }))
    await ask('PUT', '/api/state', { ...(await kept()), notes: { AAPL: 'from an AI app' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Notes for AAPL' }), { target: { value: 'from the page' } })
    expect(await screen.findByText('The settings changed in another tab and were reloaded')).toBeTruthy()
    expect((screen.getByRole('textbox', { name: 'Notes for AAPL' }) as HTMLTextAreaElement).value).toBe('from an AI app')
    expect((await kept()).notes.AAPL).toBe('from an AI app')
  })

  test('Should change the row of a symbol with its live price', async () => {
    const { doji, quote } = await setup()
    await waitFor(() => expect(row('Apple Inc.').textContent).toContain(formatPrice(POLLED_PRICE, 'AAPL')))
    await waitFor(() => expect(doji.hub.size()).toBeGreaterThan(0))
    quote('AAPL', 123.45)
    await waitFor(() => expect(row('Apple Inc.').textContent).toContain('123.45'))
  })

  test('Should tell once of an alert that fired and show its line disarmed', async () => {
    const { doji, ask } = await setup({ lines: { AAPL: [armedLine] } })
    await screen.findByText('chart of AAPL · 1 alerts')
    await waitFor(() => expect(doji.alerts.size()).toBe(1))
    await ask('PUT', '/api/test/prices', { AAPL: 100 })
    expect(await ask('PUT', '/api/test/prices', { AAPL: 200 })).toMatchObject({ body: { fired: [{ symbol: 'AAPL' }] } })
    expect(await screen.findByText('AAPL crossed 150.00 going up')).toBeTruthy()
    expect(await screen.findByText('chart of AAPL · 0 alerts')).toBeTruthy()
    expect(screen.getAllByText('AAPL crossed 150.00 going up')).toHaveLength(1)
  })

  test('Should show the logo of a company, and the initial of one without', async () => {
    const test = await prepare(list(LOGO_SYMBOL, 'KO'))
    const api = vi.spyOn(test.doji, 'api')
    test.show()
    await screen.findByText(`chart of ${LOGO_SYMBOL} · 0 alerts`)
    const image = await waitFor(() => {
      const found = row(`${LOGO_SYMBOL} Inc.`).querySelector('img')
      if (!found) throw new Error('no logo yet')
      return found
    })
    expect(await bytesAt(image.getAttribute('src') ?? '')).toEqual([...LOGO_PNG])
    // A browser asks for an image at its address, and says when there is none there.
    const none = row('KO Inc.').querySelector('img')
    if (none) {
      expect((await fetch(none.getAttribute('src') ?? '')).status).toBe(404)
      fireEvent.error(none)
    }
    await waitFor(() => {
      const asked = api.mock.calls.findIndex(([request]) => request.path === '/api/logo' && request.query.get('symbol') === 'KO')
      expect(api.mock.settledResults[asked]?.type).toBe('fulfilled')
    })
    expect(row('KO Inc.').querySelector('img')).toBeNull()
    expect(within(row('KO Inc.')).getByText('K')).toBeTruthy()
  })

  test('Should set up Telegram, the backup data and Google Drive from the settings', async () => {
    const { user, client } = await setup()
    const opened = vi.spyOn(window, 'open').mockImplementation(() => null)
    await openSettingsOn(user, 'Alerts')

    await user.type(await screen.findByLabelText('Bot token'), 'no token')
    await user.click(screen.getByRole('button', { name: 'Connect' }))
    expect(await screen.findByText('Telegram did not accept that token.')).toBeTruthy()
    await user.clear(screen.getByLabelText('Bot token'))
    await user.type(screen.getByLabelText('Bot token'), TELEGRAM_TOKEN)
    await user.click(screen.getByRole('button', { name: 'Connect' }))
    expect(await screen.findByRole('button', { name: 'Link chat' })).toBeTruthy()

    await user.click(screen.getByRole('tab', { name: 'Data' }))
    const sources = [
      ['Twelve Data', 'That does not look like a Twelve Data key.'],
      ['Alpha Vantage', 'That does not look like an Alpha Vantage key.'],
      ['Finnhub', 'That does not look like a Finnhub key.'],
    ]
    for (const [name, refused] of sources) {
      await user.type(await screen.findByLabelText(`${name} key`), 'short')
      await user.click(screen.getByRole('button', { name: `Save ${name} key` }))
      expect(await screen.findByText(refused)).toBeTruthy()
      await user.clear(screen.getByLabelText(`${name} key`))
      await user.type(screen.getByLabelText(`${name} key`), BACKUP_KEY)
      await user.click(screen.getByRole('button', { name: `Save ${name} key` }))
      expect(await screen.findByRole('button', { name: `Remove ${name} key` })).toBeTruthy()
      expect(screen.queryByText(refused)).toBeNull()
    }
    await user.click(screen.getByRole('button', { name: 'Remove Alpha Vantage key' }))
    expect(await screen.findByLabelText('Alpha Vantage key')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove Twelve Data key' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove Finnhub key' })).toBeTruthy()

    await user.click(screen.getByRole('tab', { name: 'Accounts' }))
    await user.click(await (await driveSettings()).findByRole('button', { name: 'Sign in with Google' }))
    await waitFor(() => expect(leaveFor).toHaveBeenCalledTimes(1))
    const { signInUrl } = await client.google.status()
    expect(leaveFor).toHaveBeenCalledWith(signInUrl)
    expect(opened).not.toHaveBeenCalled()
  })

  test('Should keep a note typed just before signing in to Google, before going there', async () => {
    const { user, platform } = await setup()
    await user.click(await screen.findByRole('tab', { name: 'Notes for AAPL' }))
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    await user.click(screen.getByRole('tab', { name: 'Accounts' }))
    const signIn = await (await driveSettings()).findByRole('button', { name: 'Sign in with Google' })
    let atLeaving: Promise<string | null> | null = null
    vi.mocked(leaveFor).mockImplementationOnce(() => {
      atLeaving = platform.ports.files.readText('state.json')
    })
    // Pressed well inside the pause that follows a change.
    fireEvent.change(screen.getByRole('textbox', { name: 'Notes for AAPL' }), { target: { value: 'written just before leaving' } })
    fireEvent.click(signIn)
    await waitFor(() => expect(atLeaving).not.toBeNull())
    expect(JSON.parse((await atLeaving) ?? '').notes.AAPL).toBe('written just before leaving')
  })

  test('Should say once, as doji opens, who has just signed in to Google', async () => {
    const test = await prepare()
    const api = vi.spyOn(test.doji, 'api')
    const { url } = await test.client.google.signIn()
    // What the return from Google does.
    await test.doji.finishSignIn(new URLSearchParams({ state: new URL(url).searchParams.get('state') ?? '', code: 'code' }))
    const view = test.show()
    const text = `Signed in as ${GOOGLE_EMAIL}. doji will keep your settings in your Drive.`
    const notice = await screen.findByText(text)
    expect(notice.closest('[role="status"]')).toBeTruthy()
    await test.user.click(screen.getByRole('button', { name: 'OK' }))
    expect(screen.queryByText(text)).toBeNull()
    view.unmount()
    api.mockClear()
    test.show()
    await screen.findByText('chart of AAPL · 0 alerts')
    await waitFor(() => {
      const asked = api.mock.calls.findIndex(([request]) => request.path === '/api/google/arrival')
      expect(api.mock.settledResults[asked]?.type).toBe('fulfilled')
    })
    expect(screen.queryByText(text)).toBeNull()
  })

  test('Should take the notice of a sign-in away on signing out', async () => {
    const test = await prepare()
    const { url } = await test.client.google.signIn()
    await test.doji.finishSignIn(new URLSearchParams({ state: new URL(url).searchParams.get('state') ?? '', code: 'code' }))
    test.show()
    const notice = `Signed in as ${GOOGLE_EMAIL}. doji will keep your settings in your Drive.`
    await screen.findByText(notice)
    await openSettingsOn(test.user, 'Accounts')
    const drive = await driveSettings()
    await test.user.click(await drive.findByRole('button', { name: 'Sign out of this computer' }))
    await drive.findByRole('button', { name: 'Sign in with Google' })
    await waitFor(() => expect(screen.queryByText(notice)).toBeNull())
  })

  // Signed in to a Google Drive that holds other settings than these, with the question not yet answered.
  const withQuestion = async () => {
    const test = await prepare({ notes: { KO: 'from here' } }, { ...DEFAULT_STATE, symbol: 'KO', notes: { KO: 'from Drive' } })
    const { url } = await test.client.google.signIn()
    await test.doji.finishSignIn(new URLSearchParams({ state: new URL(url).searchParams.get('state') ?? '', code: 'code' }))
    expect((await test.client.google.syncNow()).sync).toBe('choose')
    return test
  }
  const QUESTION = 'Which settings do you want to keep?'
  const DIFFERS = 'Google Drive differs. Choose in Settings.'
  const REPLACED = 'Your settings were replaced by the copy in Google Drive.'

  test('Should ask which settings to keep in a window of its own, and leave the question in the menu once closed', async () => {
    const test = await withQuestion()
    test.show()
    const window_ = await screen.findByRole('dialog', { name: QUESTION })
    expect(screen.queryByText(DIFFERS)).toBeNull()
    await test.user.keyboard('{Escape}')
    expect(window_.isConnected).toBe(false)
    const control = screen.getByRole('button', { name: `Google Drive: choose which settings to keep, ${GOOGLE_EMAIL}` })
    expect(document.activeElement).toBe(control)
    await test.user.click(control)
    expect(await screen.findByRole('button', { name: "Keep this computer's" })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: QUESTION })).toBeNull()
  })

  test('Should keep the notice in red, and ask all the same, with the account hidden from the bar', async () => {
    localStorage.setItem('doji.accountHidden', '1')
    const test = await withQuestion()
    test.show()
    expect(await screen.findByRole('dialog', { name: QUESTION })).toBeTruthy()
    expect(await screen.findByText(DIFFERS)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Google Drive: / })).toBeNull()
    localStorage.removeItem('doji.accountHidden')
  })

  test('Should tell at once that Drive replaced the settings, and take the gold mark away on OK', async () => {
    const test = await withQuestion()
    test.show()
    await test.user.click(await screen.findByRole('button', { name: "Use Google Drive's" }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: QUESTION })).toBeNull())
    look()
    expect(await screen.findByText('chart of KO · 0 alerts')).toBeTruthy()
    const told = await screen.findByText(/^Your settings were replaced by the copy in Google Drive at .*\. Your previous copy is kept as a backup\.$/)
    expect(told.closest('[role="status"]')).toBeTruthy()
    // Told by the account, and no longer by the red text of the bar.
    expect(screen.queryByText(REPLACED)).toBeNull()
    expect(screen.getByRole('button', { name: `Google Drive: settings replaced, ${GOOGLE_EMAIL}` })).toBeTruthy()
    expect(screen.getByTitle('Google Drive').textContent).toBe('Settings replaced by Drive')
    await test.user.click(within(told.closest('[role="status"]') as HTMLElement).getByRole('button', { name: 'OK' }))
    expect(told.isConnected).toBe(false)
    expect(await screen.findByRole('button', { name: `Google Drive: synced, ${GOOGLE_EMAIL}` })).toBeTruthy()
    expect(screen.queryByTitle('Google Drive')).toBeNull()
  })

  test('Should keep the red text for what Drive replaced with the account hidden from the bar', async () => {
    localStorage.setItem('doji.accountHidden', '1')
    const test = await withQuestion()
    test.show()
    await test.user.click(await screen.findByRole('button', { name: "Use Google Drive's" }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: QUESTION })).toBeNull())
    look()
    const told = await within(screen.getByRole('banner')).findByText(REPLACED)
    expect(told.getAttribute('role')).toBe('status')
    localStorage.removeItem('doji.accountHidden')
  })

  test('Should take the red text away once the person says OK to what Drive replaced, with the account hidden from the bar', async () => {
    localStorage.setItem('doji.accountHidden', '1')
    const test = await withQuestion()
    test.show()
    await test.user.click(await screen.findByRole('button', { name: "Use Google Drive's" }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: QUESTION })).toBeNull())
    look()
    const bar = within(screen.getByRole('banner'))
    await bar.findByText(REPLACED)
    const told = await screen.findByText(/^Your settings were replaced by the copy in Google Drive at /)
    await test.user.click(within(told.closest('[role="status"]') as HTMLElement).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(bar.queryByText(REPLACED)).toBeNull())
    localStorage.removeItem('doji.accountHidden')
  })

  test('Should keep a change not yet saved as the page is left', async () => {
    const { user, kept, view } = await setup()
    await user.click(await screen.findByRole('tab', { name: 'Notes for AAPL' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Notes for AAPL' }), { target: { value: 'written at the last moment' } })
    window.dispatchEvent(new Event('pagehide'))
    // Gone before the pause that follows a change ends: only what leaving the page sent can keep it.
    view.unmount()
    await waitFor(async () => expect((await kept()).notes.AAPL).toBe('written at the last moment'))
  })

  test('Should say that there is no data for a symbol Yahoo does not know', async () => {
    await setup(list(UNKNOWN_SYMBOL))
    expect(await screen.findByText(`No data for ${UNKNOWN_SYMBOL}`)).toBeTruthy()
  })

  test('Should offer to try again while Yahoo does not answer, and load the chart then', async () => {
    // A symbol of its own: the interface keeps the histories it has loaded.
    const symbol = way === OVER_HTTP ? 'RTRY' : 'AGAIN'
    const test = await prepare(list(symbol))
    await test.ask('PUT', '/api/test/yahoo', { down: true })
    test.show()
    const retry = await screen.findByRole('button', { name: 'Retry' })
    expect(screen.getByText('Could not load the data')).toBeTruthy()
    await test.ask('PUT', '/api/test/yahoo', { down: false })
    await test.user.click(retry)
    expect(await screen.findByText(`chart of ${symbol} · 0 alerts`)).toBeTruthy()
  })

  test.each([
    ['Twelve Data', 'twelveData'],
    ['Alpha Vantage', 'alphaVantage'],
  ])('Should draw the chart with %s once Yahoo has failed three times', async (name, source) => {
    // A symbol of its own, of letters alone as the backups take them: the interface keeps the histories it has loaded.
    const symbol = `${way === OVER_HTTP ? 'H' : 'P'}${source === 'twelveData' ? 'TWE' : 'ALP'}`
    const test = await prepare(list(symbol))
    await test.ask('PUT', '/api/backup', { source, key: BACKUP_KEY })
    await test.ask('PUT', '/api/test/yahoo', { down: true })
    test.show()
    await test.user.click(await screen.findByRole('button', { name: 'Retry' }))
    await test.user.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(await screen.findByText(`Data from ${name}: Yahoo is not answering`)).toBeTruthy()
    expect(screen.getByText(`chart of ${symbol} · 0 alerts`)).toBeTruthy()
    look()
    expect(await screen.findByText('Yahoo is not answering; using backup data')).toBeTruthy()
  })

  test('Should say in the top bar that Yahoo is not answering, and stop once it answers', async () => {
    const symbol = way === OVER_HTTP ? 'HNOTICE' : 'PNOTICE'
    const test = await prepare(list(symbol))
    await test.ask('PUT', '/api/test/yahoo', { down: true })
    test.show()
    await test.user.click(await screen.findByRole('button', { name: 'Retry' }))
    await test.user.click(await screen.findByRole('button', { name: 'Retry' }))
    look()
    expect(await screen.findByText('Yahoo is not answering; showing the last saved data')).toBeTruthy()
    await test.ask('PUT', '/api/test/yahoo', { down: false })
    await test.ask('GET', `/api/history?symbol=${symbol}`)
    look()
    await waitFor(() => expect(screen.queryByText('Yahoo is not answering; showing the last saved data')).toBeNull())
  })

  test("Should show Finnhub's price in the list while Yahoo's prices do not answer", async () => {
    const test = await prepare(list('KO', 'PEP'))
    await test.ask('PUT', '/api/backup', { source: 'finnhub', key: BACKUP_KEY })
    await test.ask('PUT', '/api/test/yahoo', { quotesDown: true })
    // Two failures before the page opens: its first prices are the third.
    await test.ask('GET', '/api/quotes?symbols=KO')
    await test.ask('GET', '/api/quotes?symbols=KO')
    test.show()
    await waitFor(() => expect(row('PEP Inc.').textContent).toContain(formatPrice(FINNHUB_PRICE, 'PEP')))
    expect(row('KO Inc.').textContent).toContain(formatPrice(FINNHUB_PRICE, 'KO'))
  })

  // Looks at doji at once, as when the page comes back into view.
  const look = () => fireEvent(document, new Event('visibilitychange'))

  // doji with settings kept, and its file then changed by hand into text it cannot read.
  const spoiled = async (change: (text: string) => string) => {
    const test = await prepare(list('KO'))
    const { files } = test.platform.ports
    const whole = (await files.readText('state.json')) ?? ''
    const text = change(whole)
    await files.write('state.json', text, { flushed: true })
    test.show()
    return { ...test, files, whole, text }
  }

  test('Should say what it cannot read of the settings, and open by itself once the file is right', async () => {
    const { files, whole, text } = await spoiled((kept) => kept.replace('"theme": "doji"', '"theme": "neon"'))
    expect((await screen.findByRole('alert')).textContent).toBe('doji cannot read its settings, so it has changed nothing.')
    expect(screen.getByText('doji cannot read all of these parts of state.json: theme.')).toBeTruthy()
    expect(screen.queryByText('chart of KO · 0 alerts')).toBeNull()
    expect(await files.readText('state.json')).toBe(text)
    await files.write('state.json', whole, { flushed: true })
    look()
    expect(await screen.findByText('chart of KO · 0 alerts')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  test('Should start over from settings it cannot read when told to, keeping the file', async () => {
    const { files, text, platform, user } = await spoiled(() => '{ oops')
    expect(await screen.findByText('state.json is not valid JSON.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Start over' }))
    expect(await screen.findByText('chart of AAPL · 0 alerts')).toBeTruthy()
    const copy = platform.names().find((name) => name.startsWith('state.json.bak-')) ?? ''
    expect(await files.readText(copy)).toBe(text)
  })

  test('Should say in an open page that nothing is saved while the file cannot be read', async () => {
    const { platform } = await setup(list('KO'))
    const { files } = platform.ports
    await screen.findByText('chart of KO · 0 alerts')
    const whole = (await files.readText('state.json')) ?? ''
    await files.write('state.json', '{ oops', { flushed: true })
    look()
    expect(await screen.findByText('Nothing is saved: doji cannot read state.json.')).toBeTruthy()
    await files.write('state.json', whole, { flushed: true })
    look()
    await waitFor(() => expect(screen.queryByText('Nothing is saved: doji cannot read state.json.')).toBeNull())
  })

  test('Should show an open page the settings doji has once another page starts over', async () => {
    const { platform, ask } = await setup(list('KO'))
    await screen.findByText('chart of KO · 0 alerts')
    await platform.ports.files.write('state.json', '{ oops', { flushed: true })
    look()
    await screen.findByText('Nothing is saved: doji cannot read state.json.')
    // What the button of the other page asks for.
    const { body } = (await ask('GET', '/api/state')) as { body: { problem: { id: string } } }
    expect(await ask('PUT', '/api/state/repair', { problem: body.problem.id })).toMatchObject({ status: 200 })
    look()
    expect(await screen.findByText('chart of AAPL · 0 alerts')).toBeTruthy()
    expect(screen.queryByText('Nothing is saved: doji cannot read state.json.')).toBeNull()
  })

  test('Should give the desktop app the settings and the list to save, when there is one', async () => {
    const { user, client, kept, show } = await prepare(list('KO', 'PEP'))
    const saveFile = vi.fn(async (_name: string, _file: Blob) => true)
    show({ ...client, desktop: { startAtLogin: { get: async () => false, set: async (on) => on }, menuTexts: async () => undefined, saveFile } })
    await screen.findByText('chart of KO · 0 alerts')
    await openSettingsOn(user, 'Configuration')
    await user.click(await screen.findByRole('button', { name: 'Export settings' }))
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1))
    expect(saveFile.mock.calls[0][0]).toBe(`doji-config-${todayIso()}.json`)
    const { watchlists, symbol } = await kept()
    const saved = JSON.parse(await saveFile.mock.calls[0][1].text())
    expect(saved).toMatchObject({ watchlists, symbol })
    expect(saved).not.toHaveProperty('rev')
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Watchlists' }))
    await user.click(await screen.findByRole('button', { name: 'Export as CSV' }))
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(2))
    expect(saveFile.mock.calls[1][0]).toBe('Mine.csv')
    expect((await saveFile.mock.calls[1][1].text()).startsWith('Symbol,Name,Exchange,Section')).toBe(true)
  })

  test('Should leave doji once the interface is closed', async () => {
    const { doji, view } = await setup()
    await waitFor(() => expect(doji.hub.size()).toBeGreaterThan(0))
    await waitFor(() => expect(doji.alerts.size()).toBe(1))
    view.unmount()
    await waitFor(() => expect([doji.hub.size(), doji.alerts.size()]).toEqual([0, 0]))
  })
})
