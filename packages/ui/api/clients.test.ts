// What the interface can ask of doji, through each of its two clients.
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { BackupSourceId, BackupStatus } from '../../shared/backupSources'
import { normalizeState } from '../../shared/normalizeState'
import { repoStateText, richState } from '../../shared/stateSamples'
import { type AlertEvent, type AppState, DEFAULT_STATE, type LiveTick, type TrendLine } from '../../shared/types'
import { readConfig } from '../domain/configFile'
import { adjustLinesForSplits, splitBasis } from '../domain/splits'
import { CONNECTIONS, type Connected, OVER_HTTP } from '../test/connections'
import { BACKUP_KEY, FINNHUB_PRICE, GOOGLE_EMAIL, TELEGRAM_TOKEN, UNKNOWN_SYMBOL, makeTestDoji } from '../test/dojis'
import type { DojiClient } from './client'
import { createInProcessClient } from './inProcessClient'

const open: Connected[] = []
const restores: (() => void)[] = []

afterEach(async () => {
  restores.splice(0).forEach((restore) => restore())
  await Promise.all(open.splice(0).map((connection) => connection.close()))
})

// What the page would report as errors nobody caught, kept from failing the run.
const uncaught = (): unknown[] => {
  const before = process.listeners('uncaughtException')
  const errors: unknown[] = []
  process.removeAllListeners('uncaughtException')
  process.on('uncaughtException', (error) => errors.push(error))
  restores.push(() => {
    process.removeAllListeners('uncaughtException')
    before.forEach((listener) => process.on('uncaughtException', listener))
  })
  return errors
}

// Time enough for whatever should not arrive to have arrived.
const pause = () => new Promise<void>((done) => setTimeout(done, 50))

const line = (id: string): TrendLine => ({
  id,
  pane: 'price',
  timeframe: 'D',
  p1: { date: '2026-11-18', value: 10 },
  p2: { date: '2026-11-23', value: 12 },
  color: '#2962FF',
  width: 2,
  extendRight: false,
  pricedAt: '2026-11-23',
})

// Too big for a browser to send as its page is left.
const HEAVY: AppState = { ...DEFAULT_STATE, lines: { AAPL: Array.from({ length: 400 }, (_, index) => line(`line-${index}`)) } }

const alert = (id: string): AlertEvent => ({
  id,
  symbol: 'AAPL',
  level: 190,
  price: 191,
  direction: 'up',
  at: '2026-11-24T12:00:00.000Z',
  text: null,
})

// Over 5 MB in UTF-8: 700 notes of 5000 "ñ".
const BIG_NOTES = Object.fromEntries(Array.from({ length: 700 }, (_, index) => [`N${index}`, 'ñ'.repeat(5000)]))
const BIG: AppState = { ...DEFAULT_STATE, notes: BIG_NOTES }

const symbols = (count: number): string[] => Array.from({ length: count }, (_, index) => `S${index}`)

describe.each(CONNECTIONS)('%s', (way, connect) => {
  const setup = async (over: Parameters<typeof makeTestDoji>[0] = {}) => {
    const test = makeTestDoji(over)
    const connection = await connect(test.doji)
    open.push(connection)
    return { ...test, client: connection.client }
  }

  test('Should give the settings and save them', async () => {
    const { client, ask } = await setup()
    expect(await client.getState()).toEqual(DEFAULT_STATE)
    expect(await client.putState({ ...DEFAULT_STATE, theme: 'light' })).toEqual({ kind: 'saved', rev: 2 })
    expect(await client.getState()).toMatchObject({ theme: 'light', rev: 2 })
    expect(await ask('GET', '/api/state')).toMatchObject({ body: { theme: 'light', rev: 2 } })
  })

  test('Should keep the settings of the repo state.json once imported', async () => {
    const { client } = await setup()
    const read = readConfig(repoStateText())
    if (read.kind !== 'config') throw new Error('the repo state.json was not read')
    const { rev } = await client.getState()
    expect(await client.putState({ ...read.config, rev })).toEqual({ kind: 'saved', rev: rev + 1 })
    const { watchlists, lines, notes, holdings, indicatorAlerts } = richState()
    expect(await client.getState()).toMatchObject({ watchlists, lines, notes, holdings, indicatorAlerts })
  })

  test('Should refuse a save made over settings that have changed since', async () => {
    const { client } = await setup()
    await client.putState({ ...DEFAULT_STATE, theme: 'light' })
    expect(await client.putState({ ...DEFAULT_STATE, theme: 'midnight' })).toEqual({ kind: 'conflict' })
    expect(await client.getState()).toMatchObject({ theme: 'light' })
  })

  test.each([
    ['in their order', [1, 2]],
    ['the other way round', [2, 1]],
  ])('Should keep the newest of two saves of a page that arrive %s', async (_order, sends) => {
    const { client } = await setup()
    const results = []
    for (const seq of sends) {
      results.push(await client.putState({ ...DEFAULT_STATE, notes: { KO: `send ${seq}` } }, false, [], { page: 'tab', seq }))
    }
    expect(results.map((result) => result.kind)).toEqual(['saved', 'saved'])
    expect((await client.getState()).notes.KO).toBe('send 2')
  })

  test('Should report a failure for settings doji does not take', async () => {
    const { client } = await setup()
    expect(await client.putState({ rev: 1 } as AppState)).toEqual({ kind: 'failed' })
    expect(await client.getState()).toEqual(DEFAULT_STATE)
  })

  test('Should save settings of more than 60 KB as the page is left', async () => {
    const { client, doji } = await setup()
    expect(JSON.stringify(HEAVY).length).toBeGreaterThan(60_000)
    const changed = { ...HEAVY, theme: 'light' as const }
    await client.putState(HEAVY)
    const api = vi.spyOn(doji, 'api')
    expect(await client.putState({ ...changed, rev: 2 }, true, [{ ...HEAVY, rev: 2 }])).toEqual({ kind: 'saved', rev: 3 })
    // A browser sends only what changed of settings this big. With no browser in between, they go whole.
    expect(api.mock.calls.map(([request]) => request.method)).toEqual([way === OVER_HTTP ? 'PATCH' : 'PUT'])
    expect(await client.getState()).toEqual({ ...normalizeState(changed), rev: 3 })
  })

  test('Should give everything doji knows about a symbol', async () => {
    const { client } = await setup()
    const history = await client.getHistory('AAPL')
    expect(history.info).toEqual({ symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' })
    expect(history.bars.length).toBeGreaterThan(0)
    expect(await client.getKeptHistory('AAPL')).toEqual(history)
    expect((await client.searchSymbols('apple'))[0]).toMatchObject({ symbol: 'AAPL' })
    expect(await client.searchSymbols('')).toEqual([])
    expect((await client.getQuotes(['AAPL', 'BRK-B', '^GSPC'])).map((quote) => quote.symbol)).toEqual(['AAPL', 'BRK-B', '^GSPC'])
    expect(await client.resolveSymbols([['AAPL'], [UNKNOWN_SYMBOL]])).toEqual([history.info, null])
    expect((await client.getNews('AAPL'))[0]).toMatchObject({ title: 'News about AAPL' })
    expect(await client.getProfile('KO')).toMatchObject({ name: 'KO Inc.', currency: 'USD' })
    expect((await client.getEarnings('KO')).next).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  test('Should ask for a long calendar and for the columns of a long list in batches, and join the answers', async () => {
    const { client, doji } = await setup()
    const api = vi.spyOn(doji, 'api')
    const calendar = await client.getEarningsCalendar(symbols(501))
    expect(calendar.pending).toBeGreaterThan(0)
    const metrics = await client.getWatchMetrics(symbols(250), true, true)
    expect(metrics.pending).toBeGreaterThan(0)
    const asked = api.mock.calls.map(([request]) => [request.path, (request.query.get('symbols') ?? '').split(',').length])
    expect(asked.filter(([path]) => path === '/api/earnings/calendar').map(([, count]) => count).sort()).toEqual([1, 500])
    expect(asked.filter(([path]) => path === '/api/watchlist/metrics').map(([, count]) => count).sort()).toEqual([200, 50])
  })

  test.each<[string, (client: DojiClient) => Promise<unknown>]>([
    ['invalid_symbol', (client) => client.getHistory('not a symbol')],
    ['not_found', (client) => client.getHistory(UNKNOWN_SYMBOL)],
    ['not_found', (client) => client.getProfile(UNKNOWN_SYMBOL)],
    ['invalid_token', (client) => client.telegram.connect('no token')],
    ['not_linked', (client) => client.telegram.test()],
    ['invalid_key', (client) => client.backup.save('twelveData', 'short')],
    ['invalid_source', (client) => client.backup.save('nobody' as BackupSourceId, BACKUP_KEY)],
    ['invalid_source', (client) => client.backup.remove('nobody' as BackupSourceId)],
  ])('Should reject with the code %s doji answers', async (code, ask) => {
    const { client } = await setup()
    await expect(ask(client)).rejects.toMatchObject({ code })
  })

  test('Should reject with the code unavailable while Yahoo does not answer', async () => {
    const { client, ask } = await setup()
    await ask('PUT', '/api/test/yahoo', { down: true })
    await expect(client.getHistory('KO')).rejects.toMatchObject({ code: 'unavailable' })
  })

  test('Should reject with the code not_configured a sign-in to Google that doji cannot make', async () => {
    const { client } = await setup({ withoutGoogle: true })
    await expect(client.google.signIn()).rejects.toMatchObject({ code: 'not_configured' })
  })

  test('Should connect, link, try and disconnect Telegram', async () => {
    const { client } = await setup()
    const none = { connected: false, bot: null, linked: false }
    expect(await client.telegram.status()).toEqual(none)
    expect(await client.telegram.connect(TELEGRAM_TOKEN)).toEqual({ connected: true, bot: 'doji_bot', linked: false })
    expect(await client.telegram.link()).toEqual({ connected: true, bot: 'doji_bot', linked: true })
    expect(await client.telegram.test()).toEqual({ ok: true })
    expect(await client.telegram.disconnect()).toEqual(none)
  })

  test('Should keep and remove the key of each backup source without ever giving one back', async () => {
    const { client } = await setup()
    const configured = ({ sources }: BackupStatus) => sources.filter((source) => source.configured).map((source) => source.id)
    const keys: [BackupSourceId, string][] = [
      ['twelveData', 'a'.repeat(32)],
      ['alphaVantage', 'b'.repeat(32)],
      ['finnhub', 'c'.repeat(32)],
    ]
    expect(configured(await client.backup.status())).toEqual([])
    const answers: BackupStatus[] = []
    for (const [source, key] of keys) answers.push(await client.backup.save(source, key))
    answers.push(await client.backup.status())
    expect(answers.map(configured)).toEqual([
      ['twelveData'],
      ['twelveData', 'alphaVantage'],
      ['twelveData', 'alphaVantage', 'finnhub'],
      ['twelveData', 'alphaVantage', 'finnhub'],
    ])
    keys.forEach(([, key]) => expect(JSON.stringify(answers)).not.toContain(key))
    expect(configured(await client.backup.remove('alphaVantage'))).toEqual(['twelveData', 'finnhub'])
    expect(configured(await client.backup.status())).toEqual(['twelveData', 'finnhub'])
  })

  test.each<[string, BackupSourceId]>([
    ['Twelve Data', 'twelveData'],
    ['Alpha Vantage', 'alphaVantage'],
  ])('Should give the history of %s once Yahoo has failed three times', async (name, source) => {
    const { client, ask } = await setup()
    await client.backup.save(source, BACKUP_KEY)
    await ask('PUT', '/api/test/yahoo', { down: true })
    await expect(client.getHistory('KO')).rejects.toMatchObject({ code: 'unavailable' })
    await expect(client.getHistory('KO')).rejects.toMatchObject({ code: 'unavailable' })
    const history = await client.getHistory('KO')
    expect(history).toMatchObject({ source: name, stale: false, info: { symbol: 'KO' } })
    expect(history.bars.length).toBeGreaterThan(0)
  })

  test.each<[string, BackupSourceId]>([
    ['Twelve Data', 'twelveData'],
    ['Alpha Vantage', 'alphaVantage'],
  ])("Should leave where it was a line drawn on %s's history once Yahoo comes back with its splits", async (_name, source) => {
    const { client, ask } = await setup()
    await client.backup.save(source, BACKUP_KEY)
    await ask('PUT', '/api/test/yahoo', { down: true })
    await expect(client.getHistory('KO')).rejects.toMatchObject({ code: 'unavailable' })
    await expect(client.getHistory('KO')).rejects.toMatchObject({ code: 'unavailable' })
    const backup = await client.getHistory('KO')
    const drawn = { ...line('drawn'), pricedAt: splitBasis(backup) }
    await ask('PUT', '/api/test/yahoo', { down: false })
    const yahoo = await client.getHistory('KO')
    expect(yahoo.splits.length).toBeGreaterThan(0)
    expect(adjustLinesForSplits([drawn], yahoo.splits)).toEqual({ lines: [drawn], changed: false })
  })

  test("Should give Finnhub's last price once Yahoo has failed three times", async () => {
    const { client, ask } = await setup()
    await client.backup.save('finnhub', BACKUP_KEY)
    await ask('PUT', '/api/test/yahoo', { quotesDown: true })
    await expect(client.getQuotes(['KO'])).rejects.toMatchObject({ code: 'unavailable' })
    await expect(client.getQuotes(['KO'])).rejects.toMatchObject({ code: 'unavailable' })
    expect(await client.getQuotes(['KO'])).toMatchObject([{ symbol: 'KO', price: FINNHUB_PRICE, source: 'Finnhub' }])
  })

  test('Should cancel a sign-in to Google that is under way', async () => {
    const { client } = await setup()
    await client.google.signIn()
    expect(await client.google.status()).toMatchObject({ sync: 'waiting' })
    expect(await client.google.cancelSignIn()).toMatchObject({ sync: 'signedOut', signInUrl: null })
    expect(await client.google.status()).toMatchObject({ sync: 'signedOut', signInUrl: null })
  })

  test('Should sign in to Google Drive, answer its question and sign out', async () => {
    const { client, doji } = await setup({ driveHolds: { ...DEFAULT_STATE, symbol: 'KO', notes: { KO: 'from Drive' } } })
    await client.putState({ ...DEFAULT_STATE, notes: { KO: 'from here' } })
    expect(await client.google.status()).toMatchObject({ configured: true, sync: 'signedOut' })
    const { url } = await client.google.signIn()
    expect(await client.google.status()).toMatchObject({ sync: 'waiting', signInUrl: url })
    expect(await client.google.arrival()).toEqual({ email: null })
    await doji.finishSignIn(new URLSearchParams({ state: new URL(url).searchParams.get('state') ?? '', code: 'code' }))
    expect(await client.google.arrival()).toEqual({ email: GOOGLE_EMAIL })
    expect(await client.google.arrival()).toEqual({ email: null })
    const asking = await client.google.syncNow()
    expect(asking).toMatchObject({ sync: 'choose', email: GOOGLE_EMAIL })
    expect(await client.google.choose('local', asking.choice?.id ?? '')).toMatchObject({ sync: 'idle', choice: null })
    expect((await client.getState()).notes.KO).toBe('from here')
    expect(await client.google.signOut()).toMatchObject({ sync: 'signedOut', email: null })
  })

  test('Should revoke access to Google Drive', async () => {
    const { client, doji } = await setup({ driveHolds: { ...DEFAULT_STATE, symbol: 'KO' } })
    const { url } = await client.google.signIn()
    await doji.finishSignIn(new URLSearchParams({ state: new URL(url).searchParams.get('state') ?? '', code: 'code' }))
    expect(await client.google.status()).toMatchObject({ email: GOOGLE_EMAIL })
    expect(await client.google.revokeAccess()).toMatchObject({ sync: 'signedOut', email: null })
    expect(await client.google.status()).toMatchObject({ sync: 'signedOut', email: null })
  })

  test('Should sync settings of more than 5 MB with Google Drive both ways', async () => {
    const { client, doji, google } = await setup()
    expect(await client.putState(BIG)).toMatchObject({ kind: 'saved' })
    expect(Object.keys((await client.getState()).notes)).toHaveLength(700)
    const { url } = await client.google.signIn()
    await doji.finishSignIn(new URLSearchParams({ state: new URL(url).searchParams.get('state') ?? '', code: 'code' }))
    await client.google.syncNow()
    expect(JSON.parse(google.text() ?? '{}')).toMatchObject({ notes: BIG_NOTES })
    expect(google.chunks()).toBeGreaterThanOrEqual(2)
    expect(google.multiparts()).toBe(0)

    // Another computer that has nothing yet and signs in to the account.
    const other = await setup({ driveHolds: BIG })
    const arrived = await other.client.google.signIn()
    await other.doji.finishSignIn(new URLSearchParams({ state: new URL(arrived.url).searchParams.get('state') ?? '', code: 'code' }))
    await other.client.google.syncNow()
    expect(await other.client.getState()).toMatchObject({ notes: BIG_NOTES })
  })

  // Reads the prices a client is told, once doji has been asked for them.
  const reading = (client: DojiClient, wanted: string[]) => {
    const heard: LiveTick[] = []
    const close = client.openTicks(wanted, (ticks) => heard.push(...ticks))
    return { heard, close, symbols: () => heard.map((tick) => tick.symbol) }
  }

  test('Should tell each reader the prices of its own symbols', async () => {
    const { client, doji, quote } = await setup()
    const apple = reading(client, ['AAPL'])
    const both = reading(client, ['AAPL', 'KO'])
    await vi.waitFor(() => expect(doji.hub.size()).toBeGreaterThan(0))
    quote('AAPL', 190)
    quote('KO', 60)
    await vi.waitFor(() => expect(both.symbols()).toEqual(['AAPL', 'KO']))
    expect(apple.heard.map((tick) => [tick.symbol, tick.price])).toEqual([['AAPL', 190]])
    apple.close()
    both.close()
  })

  test('Should tell a reader that joins the price doji already knows', async () => {
    const { client, doji, quote } = await setup()
    const leave = doji.hub.join(['AAPL'], () => undefined)
    quote('AAPL', 190)
    const { heard, close } = reading(client, ['AAPL'])
    await vi.waitFor(() => expect(heard.map((tick) => tick.price)).toEqual([190]))
    close()
    leave()
  })

  test('Should say nothing to a reader that has closed, and leave doji', async () => {
    const { client, doji, quote } = await setup()
    const { heard, close } = reading(client, ['AAPL'])
    await vi.waitFor(() => expect(doji.hub.size()).toBe(1))
    quote('AAPL', 190)
    close()
    await vi.waitFor(() => expect(doji.hub.size()).toBe(0))
    await pause()
    expect(heard).toEqual([])
  })

  test('Should ask doji only for symbols it can read, whatever their case', async () => {
    const { client, doji, quote } = await setup()
    const nothing = reading(client, ['not a symbol'])
    await pause()
    expect(doji.hub.size()).toBe(0)
    nothing.close()
    const some = reading(client, ['not a symbol', 'aapl', 'AAPL'])
    await vi.waitFor(() => expect(doji.hub.size()).toBe(1))
    quote('AAPL', 190)
    await vi.waitFor(() => expect(some.symbols()).toEqual(['AAPL']))
    some.close()
  })

  test('Should go on telling the other readers, and the one that failed, after a reader fails on a price', async () => {
    const { client, doji, quote } = await setup()
    const errors = uncaught()
    const other = reading(client, ['AAPL'])
    let failures = 0
    const close = client.openTicks(['AAPL'], () => {
      failures += 1
      throw new Error('the reader failed')
    })
    await vi.waitFor(() => expect(doji.hub.size()).toBeGreaterThan(0))
    quote('AAPL', 190)
    await vi.waitFor(() => expect(failures).toBe(1))
    quote('AAPL', 191)
    await vi.waitFor(() => expect(failures).toBe(2))
    expect(other.heard.map((tick) => tick.price)).toEqual([190, 191])
    await vi.waitFor(() => expect(errors).toHaveLength(2))
    other.close()
    close()
  })

  test('Should tell every reader the alerts that fire, until it closes', async () => {
    const { client, doji } = await setup()
    const heard: [string, string[]][] = []
    const readers = ['one', 'two'].map((name) => client.openAlerts((alerts) => heard.push([name, alerts.map((fired) => fired.id)])))
    await vi.waitFor(() => expect(doji.alerts.size()).toBeGreaterThan(0))
    doji.alerts.publish([alert('a1')])
    await vi.waitFor(() => expect(heard).toEqual([['one', ['a1']], ['two', ['a1']]]))
    readers.forEach((close) => close())
    await vi.waitFor(() => expect(doji.alerts.size()).toBe(0))
    doji.alerts.publish([alert('a2')])
    await pause()
    expect(heard).toHaveLength(2)
  })

  test('Should go on telling every reader the alerts after one fails on them', async () => {
    const { client, doji } = await setup()
    let failures = 0
    const failing = client.openAlerts(() => {
      failures += 1
      throw new Error('the reader failed')
    })
    const heard: string[] = []
    const other = client.openAlerts((alerts) => heard.push(...alerts.map((fired) => fired.id)))
    await vi.waitFor(() => expect(doji.alerts.size()).toBeGreaterThan(0))
    doji.alerts.publish([alert('a1')])
    await vi.waitFor(() => expect(heard).toEqual(['a1']))
    doji.alerts.publish([alert('a2')])
    await vi.waitFor(() => expect(heard).toEqual(['a1', 'a2']))
    expect(failures).toBe(2)
    failing()
    other()
  })

  test('Should give each caller an answer of its own', async () => {
    const { client } = await setup()
    const history = await client.getHistory('AAPL')
    const news = await client.getNews('AAPL')
    const state = await client.getState()
    const kept = structuredClone({ history, news, state })
    history.bars.length = 0
    news.length = 0
    state.watchlists.length = 0
    expect({ history: await client.getHistory('AAPL'), news: await client.getNews('AAPL'), state: await client.getState() }).toEqual(kept)
  })
})

test('Should give the same answers through both clients', async () => {
  const now = Date.now()
  const [served, inside] = [makeTestDoji({ now }), makeTestDoji({ now })]
  const connection = await CONNECTIONS[0][1](served.doji)
  open.push(connection)
  const everything = async (client: DojiClient) => ({
    state: await client.getState(),
    history: await client.getHistory('AAPL'),
    kept: await client.getKeptHistory('MSFT'),
    search: await client.searchSymbols('apple'),
    quotes: await client.getQuotes(['AAPL', 'EURUSD=X']),
    resolved: await client.resolveSymbols([[UNKNOWN_SYMBOL, 'MC.PA'], [UNKNOWN_SYMBOL]]),
    news: await client.getNews('AAPL'),
    profile: await client.getProfile('AAPL'),
    earnings: await client.getEarnings('AAPL'),
    calendar: await client.getEarningsCalendar(['AAPL']),
    metrics: await client.getWatchMetrics(['AAPL'], true),
    telegram: await client.telegram.status(),
    backup: await client.backup.status(),
    google: await client.google.status(),
  })
  expect(await everything(createInProcessClient(inside.doji))).toEqual(await everything(connection.client))
})
