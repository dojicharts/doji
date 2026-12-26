import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThemeProvider } from 'styled-components'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Language } from '../../../shared/i18n/languages'
import { repoStateText } from '../../../shared/stateSamples'
import { DEFAULT_STATE, type Indicators } from '../../../shared/types'
import { PALETTE } from '../../../shared/limits'
import type { DesktopApi, GoogleStatus } from '../../api/client'
import { DojiProvider } from '../../api/DojiContext'
import { createHttpClient } from '../../api/httpClient'
import { summaryOfConfig } from '../../domain/configFile'
import type { SettingsSection } from '../../domain/settingsSections'
import type { DriveNews } from '../../domain/driveLook'
import { renderWithTheme } from '../../test/render'
import { declared } from '../../test/styleRules'
import { themes } from '../../theme/tokens'
import { TopBar } from '.'

const setup = (indicators: Indicators = DEFAULT_STATE.indicators, language: Language = 'en') => {
  const handlers = {
    onOpenSearch: vi.fn(),
    onTimeframe: vi.fn(),
    onTheme: vi.fn(),
    onLanguage: vi.fn(),
    onIndicators: vi.fn(),
    onChart: vi.fn(),
    onScreenshot: vi.fn(),
    onOpenCalendar: vi.fn(),
    onReplay: vi.fn(),
    onExportConfig: vi.fn(),
    onImportConfig: vi.fn(),
    onSplit: vi.fn(),
    onShareHoldings: vi.fn(),
    onToggleList: vi.fn(),
    onShowShortcuts: vi.fn(),
  }
  renderWithTheme(
    <TopBar
      symbol="AAPL"
      timeframe="D"
      theme="midnight"
      language="system"
      indicators={indicators}
      chart={DEFAULT_STATE.chart}
      notice={null}
      split={false}
      shareHoldings={false}
      listHidden={false}
      alerts={<div tabIndex={-1}>Panel de alertas</div>}
      armedAlerts={2}
      configNow={summaryOfConfig(DEFAULT_STATE)}
      {...handlers}
    />,
    { language },
  )
  return { handlers, user: userEvent.setup() }
}

beforeEach(() => {
  localStorage.clear()
})

const SECTION_TABS: Record<SettingsSection, string> = {
  general: 'General',
  data: 'Data',
  alerts: 'Alerts',
  accounts: 'Accounts',
  config: 'Configuration',
}

const openSettings = async (user: ReturnType<typeof userEvent.setup>, section: SettingsSection = 'general') => {
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  if (section !== 'general') await user.click(screen.getByRole('tab', { name: SECTION_TABS[section] }))
}

test('Should open the symbol search from the symbol button', async () => {
  const { handlers, user } = setup()
  await user.click(screen.getByRole('button', { name: 'AAPL' }))
  expect(handlers.onOpenSearch).toHaveBeenCalledTimes(1)
})

test('Should show the bar and its menus in Spanish', async () => {
  const { handlers, user } = setup(DEFAULT_STATE.indicators, 'es')
  expect(screen.getByRole('button', { name: 'S' }).getAttribute('aria-pressed')).toBe('false')
  expect(screen.getByRole('button', { name: 'Alertas, 2 activas' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Guardar imagen' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Indicadores' }))
  expect(screen.getByRole('switch', { name: 'Volumen' })).toBeTruthy()
  expect(screen.getByRole('searchbox', { name: 'Buscar indicadores' })).toBeTruthy()
  expect(screen.getByText('Sobre el precio')).toBeTruthy()
  expect(screen.getByRole('switch', { name: 'Soportes y resistencias' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Añadir media móvil' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Gráfico' }))
  expect(screen.getByText('Escala de precios')).toBeTruthy()
  expect(screen.getByRole('radiogroup', { name: 'Escala de precios' })).toBeTruthy()
  expect(screen.getByRole('radio', { name: 'Indexada a 100' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Tipo de gráfico' }))
  expect(screen.getByRole('menuitemradio', { name: 'Velas' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Ajustes' }))
  expect(screen.getByRole('dialog', { name: 'Ajustes' })).toBeTruthy()
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['General', 'Datos', 'Alertas', 'Cuentas', 'Configuración'])
  expect(screen.getByRole('button', { name: 'Atajos de teclado' })).toBeTruthy()
  expect(screen.getByText('Idioma')).toBeTruthy()
  expect(screen.getByRole('radiogroup', { name: 'Tema' })).toBeTruthy()
  await user.click(screen.getByRole('tab', { name: 'Configuración' }))
  expect(screen.getByRole('button', { name: 'Exportar ajustes' })).toBeTruthy()
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'Tema' }))
  expect(screen.getByRole('menuitemradio', { name: 'Medianoche' })).toBeTruthy()
  expect(handlers.onOpenSearch).not.toHaveBeenCalled()
})

test('Should mark the active timeframe and report a change', async () => {
  const { handlers, user } = setup()
  expect(screen.getByRole('button', { name: 'D' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('button', { name: 'W' }).getAttribute('aria-pressed')).toBe('false')
  await user.click(screen.getByRole('button', { name: 'W' }))
  expect(handlers.onTimeframe).toHaveBeenCalledWith('W')
})

test('Should keep the indicators menu closed until asked', async () => {
  const { user } = setup()
  expect(screen.queryByRole('switch', { name: 'RSI' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Indicators' }))
  expect(screen.getByRole('switch', { name: 'RSI' })).toBeTruthy()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('switch', { name: 'RSI' })).toBeNull()
})

const withSma = (count: number): Indicators => ({
  ...DEFAULT_STATE.indicators,
  sma: Array.from({ length: count }, (_, index) => ({ id: `s${index}`, length: 20 + index, color: PALETTE[index % PALETTE.length], width: 1 })),
})

const openChartMenu = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Chart' }))

const checked = (name: string): boolean => (screen.getByRole('radio', { name }) as HTMLInputElement).checked

const openTypeMenu = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Chart type' }))

test('Should offer every chart type the engine has and mark the current one', async () => {
  const { user } = setup()
  await openTypeMenu(user)
  const types = screen.getAllByRole('menuitemradio')
  expect(types.map((type) => [type.textContent, type.getAttribute('aria-checked')])).toEqual([
    ['Candles', 'true'],
    ['Bars', 'false'],
    ['Line', 'false'],
    ['Area', 'false'],
    ['Baseline', 'false'],
  ])
  types.forEach((type) => expect(type.querySelector('svg')).not.toBeNull())
})

test('Should report the chosen chart type', async () => {
  const { handlers, user } = setup()
  await openTypeMenu(user)
  await user.click(screen.getByRole('menuitemradio', { name: 'Area' }))
  expect(handlers.onChart).toHaveBeenLastCalledWith({ ...DEFAULT_STATE.chart, type: 'area' })
})

test('Should open the chart types from the bar and close the list after a pick, with the focus back on its button', async () => {
  const { user } = setup()
  const trigger = screen.getByRole('button', { name: 'Chart type' })
  await user.click(trigger)
  expect(screen.getByRole('menu', { name: 'Chart type' })).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Candles' }))
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Bars' }))
  await user.keyboard('{Enter}')
  expect(screen.queryByRole('menu', { name: 'Chart type' })).toBeNull()
  expect(document.activeElement).toBe(trigger)
})

test('Should show the icon of the current chart type on its button', () => {
  setup()
  expect(screen.getByRole('button', { name: 'Chart type' }).querySelectorAll('svg')).toHaveLength(2)
})

test('Should offer every price scale and report the chosen one', async () => {
  const { handlers, user } = setup()
  await openChartMenu(user)
  expect(['Normal', 'Logarithmic', 'Percent', 'Indexed to 100'].map(checked)).toEqual([true, false, false, false])
  await user.click(screen.getByRole('radio', { name: 'Logarithmic' }))
  expect(handlers.onChart).toHaveBeenLastCalledWith({ ...DEFAULT_STATE.chart, scale: 'log' })
})

test('Should invert the price scale', async () => {
  const { handlers, user } = setup()
  await openChartMenu(user)
  await user.click(screen.getByRole('checkbox', { name: 'Invert scale' }))
  expect(handlers.onChart).toHaveBeenLastCalledWith({ ...DEFAULT_STATE.chart, invert: true })
})

test('Should offer every cursor mode and report the chosen one', async () => {
  const { handlers, user } = setup()
  await openChartMenu(user)
  expect(['Free', 'Magnet to close', 'Magnet to OHLC'].map(checked)).toEqual([true, false, false])
  await user.click(screen.getByRole('radio', { name: 'Magnet to OHLC' }))
  expect(handlers.onChart).toHaveBeenLastCalledWith({ ...DEFAULT_STATE.chart, cursor: 'magnetOhlc' })
})

test('Should show one menu at a time', async () => {
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: 'Indicators' }))
  await openChartMenu(user)
  expect(screen.queryByRole('switch', { name: 'RSI' })).toBeNull()
  expect(screen.getByRole('radio', { name: 'Normal' })).toBeTruthy()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('radio', { name: 'Normal' })).toBeNull()
})

test('Should ask for an image of the chart', async () => {
  const { handlers, user } = setup()
  await user.click(screen.getByRole('button', { name: 'Save image' }))
  expect(handlers.onScreenshot).toHaveBeenCalledTimes(1)
})

test('Should list the themes with the current one checked', async () => {
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: 'Theme' }))
  const options = screen.getAllByRole('menuitemradio')
  expect(options.map((option) => [option.textContent, option.getAttribute('aria-checked')])).toEqual([
    ['Doji', 'false'],
    ['Midnight', 'true'],
    ['Light', 'false'],
    ['Dracula', 'false'],
    ['Catppuccin', 'false'],
    ['One Dark Pro', 'false'],
    ['Tokyo Night', 'false'],
    ['Gruvbox', 'false'],
    ['Nord', 'false'],
    ['Solarized', 'false'],
  ])
})

test('Should ask for the theme picked and close the list', async () => {
  const { handlers, user } = setup()
  await user.click(screen.getByRole('button', { name: 'Theme' }))
  await user.click(screen.getByRole('menuitemradio', { name: 'Doji' }))
  expect(handlers.onTheme).toHaveBeenCalledWith('doji')
  expect(screen.queryByRole('menuitemradio')).toBeNull()
})

test('Should show the doji mark at the start of the bar', () => {
  setup()
  const bar = screen.getByRole('img', { name: 'doji' }).closest('header')
  expect(bar?.firstElementChild?.firstElementChild?.getAttribute('aria-label')).toBe('doji')
})

test('Should show a notice about saving when there is one', () => {
  const noop = () => undefined
  renderWithTheme(
    <TopBar
      symbol="AAPL"
      timeframe="D"
      theme="light"
      language="system"
      indicators={DEFAULT_STATE.indicators}
      notice="Could not save your changes"
      onOpenSearch={noop}
      onTimeframe={noop}
      onTheme={noop}
      onLanguage={noop}
      onIndicators={noop}
      chart={DEFAULT_STATE.chart}
      onChart={noop}
      onScreenshot={noop}
      onExportConfig={noop}
      onImportConfig={noop}
      configNow={summaryOfConfig(DEFAULT_STATE)}
      split
      onSplit={noop}
    />,
  )
  expect(screen.getByRole('status').textContent).toBe('Could not save your changes')
  expect(screen.getByRole('status').getAttribute('title')).toBe('Could not save your changes')
  expect(screen.getByRole('button', { name: 'Theme' })).toBeTruthy()
})

test('Should tell what Settings learns of Google Drive, and look again when a question comes up', async () => {
  const status = vi.fn(async () => ({ configured: false }) as GoogleStatus)
  const http = createHttpClient()
  const doji = { ...http, google: { ...http.google, status } }
  const told = vi.fn()
  const noop = () => undefined
  const bar = (asking: boolean) => (
    <ThemeProvider theme={themes.midnight}>
      <TopBar
        symbol="AAPL"
        timeframe="D"
        theme="light"
        language="system"
        indicators={DEFAULT_STATE.indicators}
        notice={null}
        driveAsking={asking}
        onDriveStatus={told}
        onOpenSearch={noop}
        onTimeframe={noop}
        onTheme={noop}
        onLanguage={noop}
        onIndicators={noop}
        chart={DEFAULT_STATE.chart}
        onChart={noop}
        onScreenshot={noop}
        onExportConfig={noop}
        onImportConfig={noop}
        configNow={summaryOfConfig(DEFAULT_STATE)}
        split
        onSplit={noop}
      />
    </ThemeProvider>
  )
  const view = render(bar(false), { wrapper: ({ children }) => <DojiProvider value={doji}>{children}</DojiProvider> })
  await openSettings(userEvent.setup(), 'accounts')
  await waitFor(() => expect(told).toHaveBeenCalledWith({ configured: false }))
  view.rerender(bar(true))
  await waitFor(() => expect(status).toHaveBeenCalledTimes(2))
  status.mockRestore()
})

test('Should keep Settings open and give the keyboard back when the backdrop of the revoke window is pressed', async () => {
  const signedIn: GoogleStatus = {
    configured: true,
    email: 'ana@example.com',
    sync: 'idle',
    signInUrl: null,
    lastSyncAt: '2026-11-27T14:05:00',
    choice: null,
    replacedRev: null,
    replaced: null,
    replacedAt: null,
    otherDoji: null,
  }
  const http = createHttpClient()
  const doji = { ...http, google: { ...http.google, status: vi.fn(async () => signedIn) } }
  const noop = () => undefined
  render(
    <ThemeProvider theme={themes.midnight}>
      <TopBar
        symbol="AAPL"
        timeframe="D"
        theme="light"
        language="system"
        indicators={DEFAULT_STATE.indicators}
        notice={null}
        onOpenSearch={noop}
        onTimeframe={noop}
        onTheme={noop}
        onLanguage={noop}
        onIndicators={noop}
        chart={DEFAULT_STATE.chart}
        onChart={noop}
        onScreenshot={noop}
        onExportConfig={noop}
        onImportConfig={noop}
        configNow={summaryOfConfig(DEFAULT_STATE)}
        split
        onSplit={noop}
      />
    </ThemeProvider>,
    { wrapper: ({ children }) => <DojiProvider value={doji}>{children}</DojiProvider> },
  )
  const user = userEvent.setup()
  await openSettings(user, 'accounts')
  await user.click(await screen.findByRole('button', { name: 'Revoke access…' }))
  const backdrop = screen.getByRole('dialog', { name: 'Revoke access?' }).parentElement as HTMLElement
  await user.click(screen.getByText('Revoke access?'))
  expect(screen.getByRole('dialog', { name: 'Revoke access?' })).toBeTruthy()
  await user.click(backdrop)
  expect(screen.queryByRole('dialog', { name: 'Revoke access?' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Sign out of this computer' })).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Revoke access…' }))
})

const configFile = (content: unknown, name = 'mi-config.json'): File =>
  new File([typeof content === 'string' ? content : JSON.stringify(content)], name, { type: 'application/json' })

const openConfigMenu = (user: ReturnType<typeof userEvent.setup>) => openSettings(user, 'config')

test('Should keep the configuration menu closed until asked', async () => {
  const { user } = setup()
  expect(screen.queryByRole('button', { name: 'Export settings' })).toBeNull()
  expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull()
  await openConfigMenu(user)
  expect(screen.getByRole('button', { name: 'Export settings' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Import settings…' })).toBeTruthy()
})

test('Should keep the positions away from the AI until the user shares them', async () => {
  const { handlers, user } = setup()
  await openSettings(user, 'accounts')
  const share = screen.getByRole('checkbox', { name: 'Share positions with the AI' }) as HTMLInputElement
  expect(share.checked).toBe(false)
  await user.click(share)
  expect(handlers.onShareHoldings).toHaveBeenCalledWith(true)
})

test('Should not offer the market ticker in the settings', async () => {
  const { user } = setup()
  await openConfigMenu(user)
  expect(screen.getByRole('button', { name: 'Export settings' })).toBeTruthy()
  expect(screen.queryByRole('checkbox', { name: 'Market ticker' })).toBeNull()
})

test('Should fold the watchlist from its button', async () => {
  const { handlers, user } = setup()
  await user.click(screen.getByRole('button', { name: 'Hide watchlist' }))
  expect(handlers.onToggleList).toHaveBeenCalledTimes(1)
})

test('Should open the list of shortcuts from the settings', async () => {
  const { handlers, user } = setup()
  await openSettings(user)
  await user.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
  expect(handlers.onShowShortcuts).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull()
})

test('Should give the focus back to Settings after the shortcuts are opened from it', async () => {
  const { user } = setup()
  await openSettings(user)
  await user.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Settings' }))
})

test('Should close another menu when Settings opens', async () => {
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: 'Indicators' }))
  expect(screen.getByRole('switch', { name: 'RSI' })).toBeTruthy()
  await openSettings(user)
  expect(screen.queryByRole('switch', { name: 'RSI' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Indicators' }).getAttribute('aria-expanded')).toBe('false')
})

test('Should open Settings with the down and up arrows of its button', async () => {
  const { user } = setup()
  const trigger = screen.getByRole('button', { name: 'Settings' })
  trigger.focus()
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull()
  await user.keyboard('{ArrowUp}')
  expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy()
})

test('Should ask for the configuration to be exported', async () => {
  const { handlers, user } = setup()
  await openConfigMenu(user)
  await user.click(screen.getByRole('button', { name: 'Export settings' }))
  expect(handlers.onExportConfig).toHaveBeenCalledTimes(1)
})

test('Should ask before replacing the configuration with the one in a file', async () => {
  const { handlers, user } = setup()
  const imported = { ...DEFAULT_STATE, theme: 'light', symbol: 'KO' }
  await openConfigMenu(user)
  await user.upload(screen.getByLabelText('Settings file'), configFile(imported))
  expect(await screen.findByText(/“mi-config\.json”/)).toBeTruthy()
  expect(handlers.onImportConfig).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Replace' }))
  expect(handlers.onImportConfig).toHaveBeenCalledTimes(1)
  expect(handlers.onImportConfig).toHaveBeenCalledWith(imported)
  expect(screen.getByRole('status').textContent).toBe('Settings imported.')
  expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull()
})

test('Should leave the configuration alone when the import is cancelled', async () => {
  const { handlers, user } = setup()
  await openConfigMenu(user)
  await user.upload(screen.getByLabelText('Settings file'), configFile(DEFAULT_STATE))
  await user.click(await screen.findByRole('button', { name: 'Cancel' }))
  expect(handlers.onImportConfig).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull()
})

test.each([['Cancel'], ['Replace']])('Should keep the keyboard on Import settings after %s of an import', async (answer) => {
  const { user } = setup()
  await openConfigMenu(user)
  await user.upload(screen.getByLabelText('Settings file'), configFile(DEFAULT_STATE))
  await user.click(await screen.findByRole('button', { name: answer }))
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Import settings…' }))
  await user.tab()
  expect(screen.getByRole('dialog', { name: 'Settings' }).contains(document.activeElement)).toBe(true)
})

test('Should refuse a file that is not a configuration', async () => {
  const { handlers, user } = setup()
  await openConfigMenu(user)
  await user.upload(screen.getByLabelText('Settings file'), configFile('hola'))
  expect((await screen.findByRole('alert')).textContent).toBe('That file is not a doji settings file.')
  expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull()
  expect(handlers.onImportConfig).not.toHaveBeenCalled()
})

test('Should show what a state.json holds and what it would replace before importing it', async () => {
  const { handlers, user } = setup()
  await openConfigMenu(user)
  await user.upload(screen.getByLabelText('Settings file'), new File([repoStateText()], 'state.json', { type: 'application/json' }))
  expect(await screen.findByText('In the file: 1 list, 2 symbols, 8 drawings, 2 alerts, 1 note, 1 position')).toBeTruthy()
  expect(screen.getByText('In doji now: 1 list, 8 symbols, 0 drawings, 0 alerts, 0 notes, 0 positions')).toBeTruthy()
  expect(screen.queryByText(/cannot read all of these parts/)).toBeNull()
  expect(handlers.onImportConfig).not.toHaveBeenCalled()
  const question = screen.getByRole('group', { name: /will be replaced with those in “state\.json”/ })
  expect(document.activeElement).toBe(question)
  expect(question.getAttribute('aria-describedby')?.split(' ').map((id) => document.getElementById(id)?.textContent)).toEqual([
    'In the file: 1 list, 2 symbols, 8 drawings, 2 alerts, 1 note, 1 position',
    'In doji now: 1 list, 8 symbols, 0 drawings, 0 alerts, 0 notes, 0 positions',
  ])
  await user.click(screen.getByRole('button', { name: 'Replace' }))
  expect(handlers.onImportConfig).toHaveBeenCalledTimes(1)
  const [imported] = handlers.onImportConfig.mock.calls[0]
  expect(imported).toMatchObject({ symbol: 'KO', notes: { KO: 'thesis' } })
  for (const name of ['savedOn', 'lineage', 'doji']) expect(imported).not.toHaveProperty(name)
})

test('Should tell each file chosen while the confirmation of another is open', async () => {
  const { handlers, user } = setup()
  await openConfigMenu(user)
  await user.upload(screen.getByLabelText('Settings file'), configFile({ ...DEFAULT_STATE, symbol: 'KO' }, 'first.json'))
  await screen.findByRole('group', { name: /“first\.json”/ })
  screen.getByRole('button', { name: 'Import settings…' }).focus()
  await user.upload(screen.getByLabelText('Settings file'), new File([repoStateText()], 'second.json', { type: 'application/json' }))
  const second = await screen.findByRole('group', { name: /“second\.json”/ })
  expect(screen.queryByRole('group', { name: /“first\.json”/ })).toBeNull()
  expect(document.activeElement).toBe(second)
  expect(screen.getByText('In the file: 1 list, 2 symbols, 8 drawings, 2 alerts, 1 note, 1 position')).toBeTruthy()
  expect(handlers.onImportConfig).not.toHaveBeenCalled()
})

test('Should refuse the settings of a newer doji', async () => {
  const { handlers, user } = setup()
  await openConfigMenu(user)
  await user.upload(screen.getByLabelText('Settings file'), configFile({ ...JSON.parse(repoStateText()), doji: { holds: 99 } }, 'state.json'))
  expect((await screen.findByRole('alert')).textContent).toBe('That file comes from a newer doji. Update doji to import it.')
  expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull()
  expect(handlers.onImportConfig).not.toHaveBeenCalled()
})

test('Should name the parts of the file it cannot read before importing it', async () => {
  const { handlers, user } = setup()
  const broken = { ...JSON.parse(repoStateText()), lines: { KO: [{ id: 'rota' }] } }
  await openConfigMenu(user)
  await user.upload(screen.getByLabelText('Settings file'), configFile(broken, 'state.json'))
  expect(await screen.findByText(/doji cannot read all of these parts of the file: .*\blines\b.*Importing leaves out what it cannot read\./)).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Replace' }))
  expect(handlers.onImportConfig).toHaveBeenCalledTimes(1)
})

test('Should accept the same file again after refusing or cancelling it', async () => {
  const { handlers, user } = setup()
  const file = configFile(DEFAULT_STATE)
  await openConfigMenu(user)
  await user.upload(screen.getByLabelText('Settings file'), file)
  await user.click(await screen.findByRole('button', { name: 'Cancel' }))
  await user.upload(screen.getByLabelText('Settings file'), file)
  await user.click(await screen.findByRole('button', { name: 'Replace' }))
  expect(handlers.onImportConfig).toHaveBeenCalledTimes(1)
})

test('Should offer the monthly timeframe', async () => {
  const { handlers, user } = setup()
  await user.click(screen.getByRole('button', { name: 'M' }))
  expect(handlers.onTimeframe).toHaveBeenCalledWith('M')
})

test('Should ask for a second chart and say that there is none yet', async () => {
  const { handlers, user } = setup()
  const toggle = screen.getByRole('button', { name: 'Two charts' })
  expect(toggle.getAttribute('aria-pressed')).toBe('false')
  await user.click(toggle)
  expect(handlers.onSplit).toHaveBeenCalledTimes(1)
})

test('Should show a forex pair like TradingView on the symbol button', () => {
  const noop = () => undefined
  renderWithTheme(
    <TopBar
      symbol="EURUSD=X"
      timeframe="D"
      theme="midnight"
      language="system"
      indicators={DEFAULT_STATE.indicators}
      notice={null}
      onOpenSearch={noop}
      onTimeframe={noop}
      onTheme={noop}
      onLanguage={noop}
      onIndicators={noop}
      chart={DEFAULT_STATE.chart}
      onChart={noop}
      onScreenshot={noop}
      onExportConfig={noop}
      onImportConfig={noop}
      configNow={summaryOfConfig(DEFAULT_STATE)}
      split={false}
      onSplit={noop}
    />,
  )
  expect(screen.getByRole('button', { name: 'EURUSD' }).textContent).toBe('EURUSD')
})

test('Should move the focus to the current theme when the list opens and through the themes with the arrow keys', async () => {
  const { user } = setup()
  screen.getByRole('button', { name: 'Theme' }).focus()
  await user.keyboard('{Enter}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Midnight' }))
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Light' }))
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Dracula' }))
  await user.keyboard('{ArrowUp}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Light' }))
  await user.keyboard('{Home}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Doji' }))
  await user.keyboard('{End}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Solarized' }))
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Doji' }))
})

test('Should give the focus back to the theme button after picking a theme or pressing Escape', async () => {
  const { handlers, user } = setup()
  const trigger = screen.getByRole('button', { name: 'Theme' })
  trigger.focus()
  await user.keyboard('{Enter}{ArrowUp}{Enter}')
  expect(handlers.onTheme).toHaveBeenCalledWith('doji')
  expect(screen.queryByRole('menu', { name: 'Theme' })).toBeNull()
  expect(document.activeElement).toBe(trigger)
  await user.keyboard('{Enter}{Escape}')
  expect(screen.queryByRole('menu', { name: 'Theme' })).toBeNull()
  expect(document.activeElement).toBe(trigger)
})

test('Should close the list of themes with Escape or a click elsewhere', async () => {
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: 'Theme' }))
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('menu', { name: 'Theme' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Theme' }))
  await user.click(document.body)
  expect(screen.queryByRole('menu', { name: 'Theme' })).toBeNull()
})

test.each([
  ['Settings', 'Settings', () => screen.getByRole('tab', { name: 'General' })],
  ['Indicators', 'Indicators', () => screen.getByRole('switch', { name: 'RSI' })],
  ['Chart', 'Chart', () => screen.getByRole('radio', { name: 'Normal' })],
  ['Alerts', 'Alerts, 2 armed', () => screen.getByText('Panel de alertas')],
] as const)('Should give the focus back to the %s button when Escape closes its menu', async (_name, label, inside) => {
  const { user } = setup()
  const trigger = screen.getByRole('button', { name: label })
  trigger.focus()
  await user.keyboard('{Enter}')
  expect(trigger.getAttribute('aria-expanded')).toBe('true')
  inside().focus()
  expect(document.activeElement).toBe(inside())
  await user.keyboard('{Escape}')
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(trigger)
})

test('Should leave the focus alone when Escape closes a menu the focus is not in', async () => {
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: 'Indicators' }))
  const save = screen.getByRole('button', { name: 'Save image' })
  save.focus()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('switch', { name: 'RSI' })).toBeNull()
  expect(document.activeElement).toBe(save)
})

test('Should open the earnings calendar from its button', async () => {
  const { handlers, user } = setup()
  await user.click(screen.getByRole('button', { name: 'Earnings calendar' }))
  expect(handlers.onOpenCalendar).toHaveBeenCalledTimes(1)
})

test('Should start a replay from its button and mark it while a replay is on', async () => {
  const { handlers, user } = setup()
  const replay = screen.getByRole('button', { name: 'Replay' })
  expect(replay.getAttribute('aria-pressed')).toBe('false')
  await user.click(replay)
  expect(handlers.onReplay).toHaveBeenCalledTimes(1)
})

test('Should show the chart in euros or in the currency of the symbol from the chart menu', async () => {
  const { handlers, user } = setup()
  await user.click(screen.getByRole('button', { name: 'Chart' }))
  expect((screen.getByRole('radio', { name: 'Symbol currency' }) as HTMLInputElement).checked).toBe(true)
  await user.click(screen.getByRole('radio', { name: 'Euros' }))
  expect(handlers.onChart).toHaveBeenLastCalledWith({ ...DEFAULT_STATE.chart, currency: 'EUR' })
})

test('Should open the alerts of the symbol from the bell, which counts the armed ones', async () => {
  const { user } = setup()
  const bell = screen.getByRole('button', { name: 'Alerts, 2 armed' })
  expect(screen.queryByText('Panel de alertas')).toBeNull()
  await user.click(bell)
  expect(screen.getByText('Panel de alertas')).toBeTruthy()
})

const SIGNED_OUT: GoogleStatus = {
  configured: true,
  email: null,
  sync: 'signedOut',
  signInUrl: null,
  lastSyncAt: null,
  choice: null,
  replacedRev: null,
  replaced: null,
  replacedAt: null,
  otherDoji: null,
}
const SYNCED: GoogleStatus = { ...SIGNED_OUT, email: 'ana@example.com', sync: 'idle', lastSyncAt: '2026-11-27T14:05:00' }
const NEWS: DriveNews = { rev: 5, how: 'copy', refused: false, at: '2026-11-27T14:05:00' }
const NARROW = '(max-width: 600px)'

type Shown = { status: GoogleStatus | null; news?: DriveNews | null; hidden?: boolean; notice?: string }

// The bar with an account, and a doji whose panel of Google Drive is told the same status.
const withAccount = (initial: Shown) => {
  const box = { ...initial }
  const http = createHttpClient()
  const doji = { ...http, google: { ...http.google, status: vi.fn(async () => box.status as GoogleStatus) } }
  const onSeen = vi.fn()
  const onAccountHidden = vi.fn()
  const noop = () => undefined
  const bar = ({ status, news = null, hidden = false, notice }: Shown) => (
    <ThemeProvider theme={themes.midnight}>
      <DojiProvider value={doji}>
        <TopBar
          symbol="AAPL"
          timeframe="D"
          theme="midnight"
          language="system"
          indicators={DEFAULT_STATE.indicators}
          chart={DEFAULT_STATE.chart}
          notice={notice ?? null}
          drive={{ status, news, onSeen }}
          accountHidden={hidden}
          onAccountHidden={onAccountHidden}
          onReplay={noop}
          onToggleList={noop}
          onOpenSearch={noop}
          onTimeframe={noop}
          onTheme={noop}
          onLanguage={noop}
          onIndicators={noop}
          onChart={noop}
          onScreenshot={noop}
          onExportConfig={noop}
          onImportConfig={noop}
          configNow={summaryOfConfig(DEFAULT_STATE)}
          split={false}
          onSplit={noop}
        />
      </DojiProvider>
    </ThemeProvider>
  )
  const view = render(bar(initial))
  const again = (next: Shown) => {
    Object.assign(box, next)
    view.rerender(bar(next))
  }
  return { ...view, again, onSeen, onAccountHidden, user: userEvent.setup() }
}

const found = (name: string) => screen.queryByRole('button', { name })
const named = (name: string) => screen.getByRole('button', { name })
const word = () => screen.queryByTitle('Google Drive')
const menuTitle = () => screen.queryByText('Google Drive')
const comesAfter = (first: Element, second: Element) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)

test.each([
  ['nothing is known of Google Drive', null],
  ['signing in is not configured', { ...SIGNED_OUT, configured: false }],
])('Should add nothing to the bar while %s', (_name, status) => {
  withAccount({ status })
  expect(found('Sign in with Google')).toBeNull()
  expect(screen.getByRole('banner').querySelector('[data-account-control]')).toBeNull()
  expect(word()).toBeNull()
})

test('Should offer to sign in at the end of the bar, apart from what gives way', async () => {
  const { user } = withAccount({ status: SIGNED_OUT })
  const control = named('Sign in with Google')
  expect(control.textContent).toBe('Sign in')
  const list = named('Hide watchlist')
  expect(comesAfter(list, control)).toBe(true)
  const main = list.parentElement as HTMLElement
  expect(main.contains(control)).toBe(false)
  expect(control.getAttribute('aria-expanded')).toBe('false')
  await user.click(control)
  expect(control.getAttribute('aria-expanded')).toBe('true')
  expect(await screen.findByRole('button', { name: 'Hide from the bar' })).toBeTruthy()
  expect(word()).toBeNull()
})

test('Should say what the button of the account is when the cursor rests on it', () => {
  withAccount({ status: SIGNED_OUT })
  expect(named('Sign in with Google').getAttribute('title')).toBe('Sign in with Google')
})

test('Should name the account and how Drive stands when the cursor rests on its mark', () => {
  withAccount({ status: SYNCED })
  expect(named('Google Drive: synced, ana@example.com').getAttribute('title')).toBe('Google Drive: synced, ana@example.com')
})

test.each([
  [SYNCED, 'synced', 'synced', null],
  [{ ...SYNCED, sync: 'syncing' as const }, 'syncing', 'syncing', null],
  [{ ...SYNCED, sync: 'offline' as const }, 'offline', 'offline', 'Drive offline'],
  [{ ...SYNCED, sync: 'failed' as const }, 'error', 'not syncing', 'Drive not syncing'],
  [{ ...SYNCED, sync: 'expired' as const }, 'error', 'sign-in expired', 'Drive sign-in expired'],
  [{ ...SYNCED, sync: 'choose' as const }, 'error', 'choose which settings to keep', 'Drive not syncing'],
])('Should show the initial of the account with the mark of how it stands (%#)', (status, mark, said, words) => {
  withAccount({ status })
  const control = named(`Google Drive: ${said}, ana@example.com`)
  expect(control.textContent).toBe('A')
  expect(control.querySelector('[data-mark]')?.getAttribute('data-mark')).toBe(mark)
  expect(word()?.textContent ?? null).toBe(words)
})

test('Should show the gold mark and say so while Drive has news', () => {
  withAccount({ status: SYNCED, news: NEWS })
  expect(named('Google Drive: settings replaced, ana@example.com').querySelector('[data-mark="replaced"]')).toBeTruthy()
  expect(word()?.textContent).toBe('Settings replaced by Drive')
})

test('Should show a ring while doji ends the return from Google', () => {
  withAccount({ status: { ...SIGNED_OUT, sync: 'waiting' } })
  expect(named('Google Drive: signing in').querySelector('[data-mark]')).toBeNull()
  expect(word()?.textContent).toBe('Signing in to Drive…')
})

test('Should say the state in words after the notice and before the icons, out of reach of the keyboard', () => {
  withAccount({ status: { ...SYNCED, sync: 'offline' }, notice: 'Could not load the euro exchange rate' })
  const words = word() as HTMLElement
  expect(words.getAttribute('aria-hidden')).toBe('true')
  expect(words.tabIndex).toBe(-1)
  expect(comesAfter(screen.getByRole('status'), words)).toBe(true)
  expect(comesAfter(words, named('Replay'))).toBe(true)
  expect(declared(words, 'display', NARROW)).toBe('none')
})

test('Should open the menu of the account from the words too, and close it from them without opening it again', async () => {
  const { user } = withAccount({ status: { ...SYNCED, sync: 'offline' } })
  const control = named('Google Drive: offline, ana@example.com')
  await user.click(word() as HTMLElement)
  expect(control.getAttribute('aria-expanded')).toBe('true')
  expect(document.activeElement).toBe(control)
  expect(await screen.findByRole('button', { name: 'Try now' })).toBeTruthy()
  await user.click(word() as HTMLElement)
  expect(control.getAttribute('aria-expanded')).toBe('false')
  expect(menuTitle()).toBeNull()
})

test('Should keep the menu of the account open while the revoke window closes with Escape or a click beside it', async () => {
  const { user } = withAccount({ status: SYNCED })
  const control = named('Google Drive: synced, ana@example.com')
  await user.click(control)
  await user.click(await screen.findByRole('button', { name: 'Revoke access…' }))
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Revoke access?' })).toBeNull()
  expect(named('Sign out of this computer')).toBeTruthy()
  expect(document.activeElement).toBe(named('Revoke access…'))
  await user.click(named('Revoke access…'))
  await user.click(screen.getByRole('dialog', { name: 'Revoke access?' }).parentElement as HTMLElement)
  expect(screen.queryByRole('dialog', { name: 'Revoke access?' })).toBeNull()
  expect(named('Sign out of this computer')).toBeTruthy()
  expect(document.activeElement).toBe(named('Revoke access…'))
})

test('Should give the focus back to the control on Escape, and close on a press elsewhere', async () => {
  const { user } = withAccount({ status: SYNCED })
  const control = named('Google Drive: synced, ana@example.com')
  control.focus()
  await user.keyboard('{Enter}')
  const sync = await screen.findByRole('button', { name: 'Sync now' })
  sync.focus()
  await user.keyboard('{Escape}')
  expect(menuTitle()).toBeNull()
  expect(document.activeElement).toBe(control)
  await user.click(control)
  await user.click(named('AAPL'))
  expect(menuTitle()).toBeNull()
})

test('Should hide the account from its menu and leave the keyboard on Settings', async () => {
  const { user, onAccountHidden } = withAccount({ status: SIGNED_OUT })
  await user.click(named('Sign in with Google'))
  await user.click(await screen.findByRole('button', { name: 'Hide from the bar' }))
  expect(onAccountHidden.mock.calls).toEqual([[true]])
  expect(menuTitle()).toBeNull()
  expect(document.activeElement).toBe(named('Settings'))
})

test('Should leave a hidden account out of the bar, with Settings to show it again', async () => {
  const { user, onAccountHidden } = withAccount({ status: { ...SYNCED, sync: 'offline' }, hidden: true })
  expect(screen.getByRole('banner').querySelector('[data-account-control]')).toBeNull()
  expect(word()).toBeNull()
  await openSettings(user, 'accounts')
  await user.click(await screen.findByRole('button', { name: 'Show in the bar' }))
  expect(onAccountHidden.mock.calls).toEqual([[false]])
  expect(screen.getByRole('button', { name: 'Settings' }).getAttribute('aria-expanded')).toBe('true')
})

test('Should take the news as seen once the menu of the account that showed them closes', async () => {
  const { user, onSeen, again } = withAccount({ status: SYNCED, news: NEWS })
  await user.click(named('Google Drive: settings replaced, ana@example.com'))
  await screen.findByRole('button', { name: 'OK' })
  again({ status: { ...SYNCED }, news: { ...NEWS } })
  expect(onSeen).not.toHaveBeenCalled()
  await user.keyboard('{Escape}')
  expect(onSeen).toHaveBeenCalledTimes(1)
  await user.click(named('Indicators'))
  await user.keyboard('{Escape}')
  expect(onSeen).toHaveBeenCalledTimes(1)
})

test('Should not take as seen news that Settings has not shown', async () => {
  const { user, onSeen } = withAccount({ status: SYNCED, news: NEWS })
  await openSettings(user, 'accounts')
  await screen.findByRole('button', { name: 'OK' })
  await user.keyboard('{Escape}')
  expect(onSeen).not.toHaveBeenCalled()
  await openSettings(user, 'accounts')
  await user.click(await screen.findByRole('button', { name: 'OK' }))
  expect(onSeen).toHaveBeenCalledTimes(1)
})

test('Should not take as seen news that no menu showed', async () => {
  const { user, onSeen, again } = withAccount({ status: SYNCED })
  const control = named('Google Drive: synced, ana@example.com')
  await user.click(control)
  await screen.findByRole('button', { name: 'Sync now' })
  await user.keyboard('{Escape}')
  again({ status: SYNCED, news: NEWS })
  await user.click(named('Indicators'))
  await user.keyboard('{Escape}')
  expect(onSeen).not.toHaveBeenCalled()
})

test('Should keep the account in sight on a narrow screen, with its menu as a sheet under the bar', async () => {
  const { user } = withAccount({ status: SIGNED_OUT })
  const control = named('Sign in with Google')
  expect(declared(control.parentElement?.parentElement as HTMLElement, 'flex')).toBe('0 0 auto')
  await user.click(control)
  const menu = (await screen.findByText('Google Drive')).parentElement?.parentElement as HTMLElement
  // Placed against the screen, as what holds the control is not as wide.
  expect(['position', 'top', 'left', 'right'].map((property) => declared(menu, property, NARROW))).toEqual(['fixed', '38px', '8px', '8px'])
  expect(declared(menu, 'width')).toBe('300px')
  expect(declared(await screen.findByRole('button', { name: 'Hide from the bar' }), 'display', NARROW)).toBe('none')
})

const COMPACT = '(max-width: 990px)'
const main = () => named('Hide watchlist').parentElement as HTMLElement

// A menu cut by what holds it could not be used: the account lies over what does not fit instead.
test('Should lie over what does not fit rather than cut it, which would cut the menus too', () => {
  withAccount({ status: SIGNED_OUT })
  expect([declared(main(), 'overflow-x'), declared(main(), 'overflow')]).toEqual([undefined, undefined])
  const pin = named('Sign in with Google').parentElement?.parentElement as HTMLElement
  expect(declared(pin, 'position')).toBe('relative')
  // The colour of the bar, as jsdom writes it.
  expect(declared(pin, 'background')).toBe('rgb(0, 0, 0)')
  expect(declared(pin, 'align-self')).toBe('stretch')
})

const padding = (name: string) => declared(named(name), 'padding-left', COMPACT)

test('Should make room for the account by drawing the rest of the bar closer, on screens that need it', () => {
  withAccount({ status: SIGNED_OUT })
  expect([padding('AAPL'), padding('Settings'), padding('Replay'), padding('Hide watchlist')]).toEqual(['4px', '4px', '4px', '4px'])
  expect(declared(main(), 'gap', COMPACT)).toBe('2px')
  expect(declared(screen.getByRole('banner'), 'padding', COMPACT)).toBe('0px 4px')
})

const TIGHT = '(max-width: 740px)'

// The bar needs about 740 px drawn closer with its carets and about 564 px without them: from 601 to 740 px it fits only without.
test('Should drop the carets and the gaps below 740 px, so that the bar fits beside the account down to 601 px', () => {
  withAccount({ status: SIGNED_OUT })
  const caret = named('Indicators').querySelector('svg[width="8"]')?.parentElement as HTMLElement
  expect(declared(caret, 'display')).toBe('inline-flex')
  expect(declared(caret, 'display', TIGHT)).toBe('none')
  expect([declared(main(), 'gap', TIGHT), declared(main().firstElementChild?.nextElementSibling?.nextElementSibling as HTMLElement, 'margin', TIGHT)]).toEqual(['0px', '0px'])
})

test('Should keep the carets while the account is hidden', () => {
  withAccount({ status: SIGNED_OUT, hidden: true })
  const caret = named('Indicators').querySelector('svg[width="8"]')?.parentElement as HTMLElement
  expect(declared(caret, 'display', TIGHT)).toBeUndefined()
})

test.each([
  ['signing in is not configured', { status: { ...SIGNED_OUT, configured: false } }],
  ['the account is hidden', { status: SIGNED_OUT, hidden: true }],
])('Should leave the bar as it was while %s', (_name, shown) => {
  withAccount(shown)
  expect([padding('AAPL'), padding('Settings'), padding('Replay')]).toEqual([undefined, undefined, undefined])
  expect(declared(main(), 'gap', COMPACT)).toBeUndefined()
})

// Narrower than this, the words make the control need more room than the bar has without it.
test('Should show the cloud alone, without «Sign in», before the words would hide an icon of the bar', () => {
  withAccount({ status: SIGNED_OUT })
  expect(declared(screen.getByText('Sign in'), 'display', '(max-width: 840px)')).toBe('none')
})

const WIDE = '(min-width: 601px)'

test('Should drop the words rather than move an icon when they do not fit, once the notice is down to an ellipsis', () => {
  withAccount({ status: { ...SYNCED, sync: 'offline' }, notice: 'Could not save your changes' })
  const words = word() as HTMLElement
  const notice = screen.getByRole('status')
  const slot = words.parentElement as HTMLElement
  expect(notice.parentElement).toBe(slot)
  // What does not fit beside the notice goes to a second line, which is out of sight.
  expect(['display', 'flex-wrap', 'overflow', 'height', 'min-width'].map((property) => declared(slot, property, WIDE))).toEqual(['flex', 'wrap', 'hidden', '38px', '16px'])
  // It gives way before any button does.
  expect(declared(slot, 'flex-shrink', WIDE)).toBe('1000')
  // The notice has the gap before it, as it does without words.
  expect(declared(slot, 'margin-left')).toBeUndefined()
  // The notice itself never goes there: it asks for no more room than there is.
  expect([declared(notice, 'flex', WIDE), declared(notice, 'min-width', WIDE)]).toEqual(['1 1 0px', 'min(96px, 100%)'])
  // A narrow screen has no words, and is left as it was.
  expect(declared(slot, 'display')).toBe('contents')
})

// With the bar full, the gap before an empty slot would move the icons by that much.
test('Should take no room for the words while they do not fit, not even a gap', () => {
  withAccount({ status: { ...SYNCED, sync: 'offline' } })
  const slot = (word() as HTMLElement).parentElement as HTMLElement
  expect([declared(slot, 'margin-left'), declared(slot, 'margin-left', COMPACT)]).toEqual(['-4px', '-2px'])
})

test('Should leave the notice as it was while there are no words beside it', () => {
  withAccount({ status: SYNCED, notice: 'Could not save your changes' })
  const notice = screen.getByRole('status')
  const slot = notice.parentElement as HTMLElement
  expect([declared(slot, 'display'), declared(slot, 'display', WIDE)]).toEqual(['contents', undefined])
  expect([declared(notice, 'flex', WIDE), declared(notice, 'flex-shrink')]).toEqual([undefined, undefined])
})

const inSettings = async (desktop: DesktopApi | undefined) => {
  const noop = () => undefined
  const doji = { ...createHttpClient(), ...(desktop ? { desktop } : {}) }
  render(
    <ThemeProvider theme={themes.midnight}>
      <DojiProvider value={doji}>
        <TopBar
          symbol="AAPL"
          timeframe="D"
          theme="midnight"
          language="system"
          indicators={DEFAULT_STATE.indicators}
          chart={DEFAULT_STATE.chart}
          notice={null}
          onReplay={noop}
          onToggleList={noop}
          onOpenSearch={noop}
          onTimeframe={noop}
          onTheme={noop}
          onLanguage={noop}
          onIndicators={noop}
          onChart={noop}
          onScreenshot={noop}
          onExportConfig={noop}
          onImportConfig={noop}
          configNow={summaryOfConfig(DEFAULT_STATE)}
          split={false}
          onSplit={noop}
          shareHoldings={false}
          onShareHoldings={noop}
        />
      </DojiProvider>
    </ThemeProvider>,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
}

test('Should offer to open doji when the computer starts only in the app, in General', async () => {
  await inSettings({ startAtLogin: { get: async () => true, set: async (on) => on }, menuTexts: async () => undefined })
  const row = await screen.findByRole('checkbox', { name: 'Open doji when the computer starts' })
  expect(within(screen.getByRole('tabpanel', { name: 'General' })).getByRole('checkbox', { name: 'Open doji when the computer starts' })).toBe(row)
  expect(comesAfter(screen.getByRole('radiogroup', { name: 'Theme' }), row)).toBe(true)
})

test('Should not offer to open doji when the computer starts outside the app', async () => {
  await inSettings(undefined)
  expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeTruthy()
  expect(screen.queryByRole('checkbox', { name: 'Open doji when the computer starts' })).toBeNull()
  await userEvent.click(screen.getByRole('tab', { name: 'Accounts' }))
  expect(screen.getByRole('checkbox', { name: 'Share positions with the AI' })).toBeTruthy()
})

const POPUPS = [
  ['Chart type', 'menu'],
  ['Indicators', 'dialog'],
  ['Chart', 'dialog'],
  ['Settings', 'dialog'],
  ['Theme', 'menu'],
] as const

test('Should mark every menu of the bar as a popup with an arrow', async () => {
  const { user } = setup()
  for (const [name, popup] of POPUPS) {
    const trigger = screen.getByRole('button', { name })
    expect(trigger.getAttribute('aria-haspopup')).toBe(popup)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(trigger.querySelector('svg[width="8"]')).not.toBeNull()
    await user.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    await user.keyboard('{Escape}')
  }
})

test('Should open a menu with the down arrow and walk through its controls with the arrow keys', async () => {
  const { handlers, user } = setup()
  const trigger = screen.getByRole('button', { name: 'Chart' })
  trigger.focus()
  await user.keyboard('{ArrowDown}')
  expect(trigger.getAttribute('aria-expanded')).toBe('true')
  const active = () => document.activeElement
  expect(active()).toBe(screen.getByRole('radio', { name: 'Normal' }))
  await user.keyboard('{ArrowDown}')
  expect(active()).toBe(screen.getByRole('checkbox', { name: 'Invert scale' }))
  await user.keyboard('{ArrowDown}')
  expect(active()).toBe(screen.getByRole('radio', { name: 'Free' }))
  await user.keyboard('{ArrowDown}')
  expect(active()).toBe(screen.getByRole('radio', { name: 'Symbol currency' }))
  await user.keyboard('{ArrowDown}')
  expect(active()).toBe(screen.getByRole('radio', { name: 'Normal' }))
  await user.keyboard('{ArrowUp}')
  expect(active()).toBe(screen.getByRole('radio', { name: 'Symbol currency' }))
  await user.keyboard('{Home}')
  expect(active()).toBe(screen.getByRole('radio', { name: 'Normal' }))
  await user.keyboard('{End}')
  expect(active()).toBe(screen.getByRole('radio', { name: 'Symbol currency' }))
  expect(handlers.onChart).not.toHaveBeenCalled()
  screen.getByRole('radio', { name: 'Free' }).focus()
  await user.keyboard('{ArrowRight}')
  expect(handlers.onChart).toHaveBeenLastCalledWith({ ...DEFAULT_STATE.chart, cursor: 'magnet' })
  await user.keyboard('{Escape}')
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(active()).toBe(trigger)
})

test('Should open a menu on its last control with the up arrow', async () => {
  const { user } = setup()
  const trigger = screen.getByRole('button', { name: 'Chart' })
  trigger.focus()
  await user.keyboard('{ArrowUp}')
  expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Symbol currency' }))
})

test('Should keep the arrows of a number field for its number', async () => {
  const { user } = setup(withSma(1))
  await user.click(screen.getByRole('button', { name: 'Indicators' }))
  await user.click(screen.getByRole('button', { name: 'Settings of SMA 20' }))
  const length = screen.getByRole('spinbutton', { name: 'Length of SMA 20' })
  length.focus()
  await user.keyboard('{ArrowUp}')
  expect(document.activeElement).toBe(length)
  await user.keyboard('{Home}')
  expect(document.activeElement).toBe(length)
})

test('Should walk through the themes with the arrow keys and leave with Escape', async () => {
  const { user } = setup()
  const trigger = screen.getByRole('button', { name: 'Theme' })
  trigger.focus()
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Midnight' }))
  await user.keyboard('{End}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Solarized' }))
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('menu', { name: 'Theme' })).toBeNull()
  expect(document.activeElement).toBe(trigger)
})

test('Should keep the width of each menu fixed', async () => {
  const { user } = setup()
  const widths: [string, string, string][] = [
    ['Chart type', 'menu', '200px'],
    ['Indicators', 'dialog', '280px'],
    ['Chart', 'dialog', '280px'],
    ['Theme', 'menu', '200px'],
  ]
  for (const [name, role, width] of widths) {
    await user.click(screen.getByRole('button', { name }))
    const panel = screen.getByRole(role, { name })
    expect(declared(panel, 'width')).toBe(width)
    expect(declared(panel, 'min-width')).toBeUndefined()
    await user.keyboard('{Escape}')
  }
})

test('Should give the indicators a height of their own that does not change with what is switched on', async () => {
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: 'Indicators' }))
  const panel = screen.getByRole('dialog', { name: 'Indicators' })
  const height = declared(panel, 'height')
  expect(height).toMatch(/^min\(520px, /)
  expect(declared(panel, 'overflow')).toBe('hidden')
  await user.click(screen.getByRole('switch', { name: 'MACD' }))
  expect(declared(panel, 'height')).toBe(height)
})

test('Should open the indicators with the arrow down on the search and walk on to the list', async () => {
  const { user } = setup()
  const trigger = screen.getByRole('button', { name: 'Indicators' })
  trigger.focus()
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search indicators' }))
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add moving average' }))
  await user.keyboard('{Escape}')
  expect(document.activeElement).toBe(trigger)
})

test('Should go back from the settings of an indicator with Escape and close the menu with the next one', async () => {
  const { user } = setup()
  const trigger = screen.getByRole('button', { name: 'Indicators' })
  await user.click(trigger)
  await user.click(screen.getByRole('button', { name: 'Settings of MACD' }))
  await user.keyboard('{Escape}')
  expect(screen.getByRole('dialog', { name: 'Indicators' })).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Settings of MACD' }))
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog', { name: 'Indicators' })).toBeNull()
  expect(document.activeElement).toBe(trigger)
})

test('Should give Settings a window of its own width, which does not depend on the bar', async () => {
  const { user } = setup()
  await openSettings(user)
  const dialog = screen.getByRole('dialog', { name: 'Settings' })
  expect(declared(dialog, 'width')).toBe('720px')
  expect(declared(dialog, 'position')).toBeUndefined()
  expect(declared(dialog.parentElement as HTMLElement, 'position')).toBe('fixed')
})

test('Should choose the price scale, the cursor and the currency with segmented buttons', async () => {
  const { handlers, user } = setup()
  await openChartMenu(user)
  for (const [group, options] of [
    ['Price scale', ['Normal', 'Logarithmic', 'Percent', 'Indexed to 100']],
    ['Cursor', ['Free', 'Magnet to close', 'Magnet to OHLC']],
    ['Currency', ['Symbol currency', 'Euros']],
  ] as const) {
    const names = within(screen.getByRole('radiogroup', { name: group }))
      .getAllByRole('radio')
      .map((radio) => radio.getAttribute('aria-label'))
    expect(names).toEqual(options)
  }
  await user.click(screen.getByRole('radio', { name: 'Percent' }))
  expect(handlers.onChart).toHaveBeenLastCalledWith({ ...DEFAULT_STATE.chart, scale: 'percent' })
})

test('Should pull a menu back inside the screen when it would run past its right edge', async () => {
  const { user } = setup()
  const width = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(640)
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ right: 700 } as DOMRect)
  await user.click(screen.getByRole('button', { name: 'Chart' }))
  expect(screen.getByRole('dialog', { name: 'Chart' }).style.left).toBe('-68px')
  rect.mockRestore()
  width.mockRestore()
})

test('Should leave a menu where it opens when it fits the screen', async () => {
  const { user } = setup()
  const width = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1440)
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ right: 700 } as DOMRect)
  await user.click(screen.getByRole('button', { name: 'Chart' }))
  expect(screen.getByRole('dialog', { name: 'Chart' }).style.left).toBe('')
  rect.mockRestore()
  width.mockRestore()
})

test('Should not shift a menu anchored to the right edge, which already ends where its button does', async () => {
  const { user } = setup()
  const width = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(640)
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ right: 636 } as DOMRect)
  await user.click(screen.getByRole('button', { name: 'Theme' }))
  expect(screen.getByRole('menu', { name: 'Theme' }).style.left).toBe('')
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: 'Alerts, 2 armed' }))
  expect(screen.getByText('Panel de alertas').parentElement?.style.left).toBe('')
  rect.mockRestore()
  width.mockRestore()
})

test('Should keep Escape inside the list of themes and of chart types, so that it does not also reach the page', async () => {
  const { user } = setup()
  const heard = vi.fn()
  window.addEventListener('keydown', heard)
  for (const name of ['Theme', 'Chart type']) {
    const trigger = screen.getByRole('button', { name })
    await user.click(trigger)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu', { name })).toBeNull()
    expect(document.activeElement).toBe(trigger)
  }
  expect(heard).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Chart' }))
  await user.keyboard('{Escape}')
  expect(heard).toHaveBeenCalledTimes(1)
  window.removeEventListener('keydown', heard)
})

test('Should walk on from the colour picker of a moving average to its widths', async () => {
  const { user } = setup(withSma(1))
  await user.click(screen.getByRole('button', { name: 'Indicators' }))
  await user.click(screen.getByRole('button', { name: 'Settings of SMA 20' }))
  screen.getByLabelText('Other color for SMA 20').focus()
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Width 1 of SMA 20' }))
  await user.keyboard('{ArrowUp}')
  expect(document.activeElement).toBe(screen.getByLabelText('Other color for SMA 20'))
})

type Waiting = { language?: Language; notice?: string | null; restarting?: boolean; status?: GoogleStatus; waiting?: boolean }

// The bar while a new version waits for a restart.
const withNewVersion = ({ language = 'en', notice = null, restarting = false, status, waiting = true }: Waiting = {}) => {
  const onRestart = vi.fn()
  const onDismiss = vi.fn()
  const noop = () => undefined
  renderWithTheme(
    <TopBar
      symbol="AAPL"
      timeframe="D"
      theme="midnight"
      language="system"
      indicators={DEFAULT_STATE.indicators}
      chart={DEFAULT_STATE.chart}
      notice={notice}
      {...(status ? { drive: { status, news: null, onSeen: noop } } : {})}
      update={waiting ? { version: '0.5.0', restarting, onRestart, onDismiss } : null}
      onToggleList={noop}
      onOpenSearch={noop}
      onTimeframe={noop}
      onTheme={noop}
      onLanguage={noop}
      onIndicators={noop}
      onChart={noop}
      onScreenshot={noop}
      onExportConfig={noop}
      onImportConfig={noop}
      configNow={summaryOfConfig(DEFAULT_STATE)}
      split={false}
      onSplit={noop}
    />,
    { language },
  )
  return { onRestart, onDismiss, user: userEvent.setup() }
}

test.each([
  ['en', 'doji 0.5.0 is ready', "What's new", 'Restart', 'Later'],
  ['es', 'doji 0.5.0 está lista', 'Qué trae', 'Reiniciar', 'Más tarde'],
] as const)('Should say in %s that a new version is ready, with what it brings and a restart', (language, ready, whatsNew, restart, later) => {
  withNewVersion({ language })
  const banner = screen.getByRole('status')
  expect(within(banner).getByText(ready)).toBeTruthy()
  const link = within(banner).getByRole('link', { name: whatsNew })
  expect([link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel')]).toEqual([
    'https://github.com/dojicharts/doji/releases/tag/v0.5.0',
    '_blank',
    'noreferrer',
  ])
  expect(within(banner).getByRole('button', { name: restart }).getAttribute('title')).toBe(ready)
  expect(within(banner).getByRole('button', { name: later })).toBeTruthy()
})

test('Should restart, and dismiss leaving the focus on Settings', async () => {
  const { onRestart, onDismiss, user } = withNewVersion()
  await user.click(named('Restart'))
  expect(onRestart).toHaveBeenCalledTimes(1)
  expect(onDismiss).not.toHaveBeenCalled()
  await user.click(named('Later'))
  expect(onDismiss).toHaveBeenCalledTimes(1)
  expect(document.activeElement).toBe(named('Settings'))
})

test('Should not take another restart while one is under way, keeping the keyboard on the button', async () => {
  const { onRestart, user } = withNewVersion({ restarting: true })
  const restart = named('Restart') as HTMLButtonElement
  expect(restart.getAttribute('aria-disabled')).toBe('true')
  // A disabled button would drop the keyboard to the start of the page.
  expect(restart.disabled).toBe(false)
  await user.click(restart)
  expect(document.activeElement).toBe(restart)
  await user.keyboard('{Enter}')
  expect(onRestart).not.toHaveBeenCalled()
})

test('Should leave the bar as it was while there is no new version', () => {
  withNewVersion({ waiting: false })
  expect(screen.queryByRole('status')).toBeNull()
  expect(found('Restart')).toBeNull()
  expect([declared(main(), 'gap', UPDATE_COMPACT), declared(named('Settings'), 'padding-left', UPDATE_COMPACT)]).toEqual([undefined, undefined])
})

const UPDATE_COMPACT = '(max-width: 1279px)'
const UPDATE_SHORT = '(max-width: 1160px)'
const textOf = () => screen.getByText('doji 0.5.0 is ready').parentElement as HTMLElement

test('Should draw the bar closer below 1280 px while a new version is told', () => {
  withNewVersion()
  expect(declared(main(), 'gap', UPDATE_COMPACT)).toBe('2px')
  expect([declared(named('AAPL'), 'padding-left', UPDATE_COMPACT), declared(named('Settings'), 'padding-left', UPDATE_COMPACT)]).toEqual(['4px', '4px'])
  expect(declared(main(), 'gap')).toBe('4px')
})

test('Should shorten its own text when there is no room and no red notice', () => {
  withNewVersion()
  const banner = screen.getByRole('status')
  expect(declared(banner, 'flex')).toBe('0 1000 auto')
  expect(declared(textOf(), 'display', UPDATE_SHORT)).toBeUndefined()
  expect(declared(screen.getByText('doji 0.5.0 is ready'), 'text-overflow')).toBe('ellipsis')
})

test('Should give the whole text of the version on hover, where it may be cut', () => {
  withNewVersion()
  expect(screen.getByText('doji 0.5.0 is ready').getAttribute('title')).toBe('doji 0.5.0 is ready')
})

// Stretched to the width of the line above, the empty room beside it would open the browser too.
test('Should make the link no wider than its words', () => {
  withNewVersion()
  const link = screen.getByRole('link', { name: "What's new" })
  expect([declared(link, 'align-self'), declared(link, 'max-width')]).toEqual(['flex-start', '100%'])
})

test.each([
  ['alone', undefined],
  ['with words about Google Drive', { ...SYNCED, sync: 'offline' as const }],
])('Should live beside a red notice %s, which gives way first, and keep only its buttons up to 1160 px', (_name, status) => {
  withNewVersion({ notice: 'Yahoo is not answering', status })
  const warning = screen.getByText('Yahoo is not answering')
  const banner = screen.getByText('doji 0.5.0 is ready').closest('[role="status"]') as HTMLElement
  expect(banner).not.toBe(warning)
  expect(declared(banner, 'flex')).toBe('0 0 auto')
  if (!status) expect(declared(warning, 'flex-shrink')).toBe('1000')
  expect(declared(textOf(), 'display', UPDATE_SHORT)).toBe('none')
  expect(named('Restart')).toBeTruthy()
  expect(named('Later')).toBeTruthy()
})
