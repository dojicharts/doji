// The whole interface over a doji, through each of its two clients. Only the chart is left out: it needs a canvas.
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import spark from '../core/provider/__fixtures__/spark.json'
import { todayIso } from '../shared/dates'
import { type AppState, DEFAULT_STATE, type Drawing, type History, type HorizontalLine } from '../shared/types'
import { DojiProvider } from './api/DojiContext'
import type { DojiClient } from './api/client'
import { App } from './App'
import { formatPrice } from './chart/format'
import { leaveFor } from './domain/leaveFor'
import { CONNECTIONS, type Connected, OVER_HTTP } from './test/connections'
import { BACKUP_KEY, FINNHUB_PRICE, GOOGLE_EMAIL, LOGO_PNG, LOGO_SYMBOL, TELEGRAM_TOKEN, UNKNOWN_SYMBOL, makeTestDoji } from './test/dojis'

vi.mock('./chart/ChartView', () => ({
  ChartView: ({ history, lines }: { history: History; lines: Drawing[] }) => (
    <>
      <div>{`chart of ${history.info.symbol} · ${lines.filter((line) => 'alert' in line && line.alert).length} alerts`}</div>
      {history.source && <div>{`data from ${history.source}`}</div>}
    </>
  ),
}))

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

  test('Should tell the desktop app the texts of its menus, again when the language changes', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US'])
    const test = await prepare()
    const menuTexts = vi.fn(async () => undefined)
    const desktop = { startAtLogin: { get: async () => false, set: async () => false }, menuTexts }
    render(
      <DojiProvider value={{ ...test.client, desktop }}>
        <App />
      </DojiProvider>,
    )
    await waitFor(() => expect(menuTexts).toHaveBeenLastCalledWith({ open: 'Open doji', quit: 'Quit doji' }))
    await test.user.click(await screen.findByRole('button', { name: 'Settings' }))
    await test.user.click(screen.getByRole('radio', { name: 'Español' }))
    await waitFor(() => expect(menuTexts).toHaveBeenLastCalledWith({ open: 'Abrir doji', quit: 'Salir de doji' }))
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
    expect(await screen.findByText(`data from ${name}`)).toBeTruthy()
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
