import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { type ReactElement, useState } from 'react'
import { ThemeProvider } from 'styled-components'
import { beforeEach, expect, test, vi } from 'vitest'
import type { ThemeName } from '../../../shared/types'
import { DEFAULT_STATE } from '../../../shared/types'
import type { DesktopApi, GoogleStatus } from '../../api/client'
import { DojiProvider } from '../../api/DojiContext'
import { createHttpClient } from '../../api/httpClient'
import { summaryOfConfig } from '../../domain/configFile'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { THEME_OPTIONS, themes } from '../../theme/tokens'
import { SettingsDialog } from '.'

const SECTIONS = ['General', 'Data', 'Alerts', 'Accounts', 'Configuration']

const SIGNED_IN: GoogleStatus = {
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

type Options = { desktop?: DesktopApi; google?: GoogleStatus; shortcuts?: boolean }

const mount = ({ desktop, google, shortcuts = true }: Options = {}) => {
  const handlers = {
    onTheme: vi.fn(),
    onLanguage: vi.fn(),
    onExport: vi.fn(),
    onImport: vi.fn(),
    onShareHoldings: vi.fn(),
    onShowShortcuts: vi.fn(),
    onClose: vi.fn(),
  }
  const http = createHttpClient()
  const doji = {
    ...http,
    ...(google ? { google: { ...http.google, status: vi.fn(async () => google) } } : {}),
    ...(desktop ? { desktop } : {}),
  }
  const Dialog = (): ReactElement => {
    const [theme, setTheme] = useState<ThemeName>('midnight')
    return (
      <SettingsDialog
        theme={theme}
        onTheme={(next) => {
          handlers.onTheme(next)
          setTheme(next)
        }}
        language="system"
        onLanguage={handlers.onLanguage}
        onExport={handlers.onExport}
        onImport={handlers.onImport}
        configNow={summaryOfConfig(DEFAULT_STATE)}
        shareHoldings={false}
        onShareHoldings={handlers.onShareHoldings}
        onShowShortcuts={shortcuts ? handlers.onShowShortcuts : undefined}
        drive={{}}
        onClose={handlers.onClose}
      />
    )
  }
  const view = render(
    <ThemeProvider theme={themes.midnight}>
      <LanguageProvider language="en">
        <DojiProvider value={doji}>
          <Dialog />
        </DojiProvider>
      </LanguageProvider>
    </ThemeProvider>,
  )
  return { handlers, view, user: userEvent.setup() }
}

const tab = (name: string) => screen.getByRole('tab', { name })

const selected = () => screen.getAllByRole('tab').filter((one) => one.getAttribute('aria-selected') === 'true').map((one) => one.textContent)

beforeEach(() => {
  localStorage.clear()
})

test('Should open on General with the focus on its tab, as a modal dialog named Settings', () => {
  mount()
  const dialog = screen.getByRole('dialog', { name: 'Settings' })
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  expect(document.activeElement).toBe(tab('General'))
  expect(selected()).toEqual(['General'])
  expect(screen.getByRole('tabpanel', { name: 'General' })).toBeTruthy()
})

test('Should list the five sections in order and show only the chosen one', async () => {
  const { user } = mount()
  expect(screen.getByRole('tablist', { name: 'Sections' }).getAttribute('aria-orientation')).toBe('vertical')
  expect(screen.getAllByRole('tab').map((one) => one.textContent)).toEqual(SECTIONS)
  expect(screen.getAllByRole('tab').map((one) => one.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1', '-1'])
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
  expect(screen.getByText('Language')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Export settings' })).toBeNull()
  await user.click(tab('Configuration'))
  expect(screen.getByRole('button', { name: 'Export settings' })).toBeTruthy()
  expect(screen.queryByText('Language')).toBeNull()
  expect(screen.getByRole('tabpanel', { name: 'Configuration' })).toBeTruthy()
  expect(tab('Configuration').getAttribute('aria-controls')).toBe(screen.getByRole('tabpanel').id)
})

test('Should put each part in its section', async () => {
  const { user } = mount({
    desktop: { startAtLogin: { get: async () => false, set: async (on) => on }, menuTexts: async () => undefined },
    google: SIGNED_IN,
  })
  const panel = () => within(screen.getByRole('tabpanel'))
  expect(panel().getByRole('radio', { name: 'English' })).toBeTruthy()
  expect(panel().getByRole('radiogroup', { name: 'Theme' })).toBeTruthy()
  expect(await panel().findByRole('checkbox', { name: 'Open doji when the computer starts' })).toBeTruthy()
  expect(panel().getByRole('button', { name: 'Keyboard shortcuts' })).toBeTruthy()
  await user.click(tab('Data'))
  expect(await panel().findByLabelText('Twelve Data key')).toBeTruthy()
  expect(panel().getByLabelText('Alpha Vantage key')).toBeTruthy()
  expect(panel().getByLabelText('Finnhub key')).toBeTruthy()
  await user.click(tab('Alerts'))
  expect(await panel().findByLabelText('Bot token')).toBeTruthy()
  await user.click(tab('Accounts'))
  expect(await panel().findByText('Google Drive')).toBeTruthy()
  expect(panel().getByRole('checkbox', { name: 'Share positions with the AI' })).toBeTruthy()
})

test('Should move between sections with the up and down arrows, Home and End, wrapping around', async () => {
  const { user } = mount()
  await user.keyboard('{ArrowDown}')
  expect(selected()).toEqual(['Data'])
  expect(document.activeElement).toBe(tab('Data'))
  expect(tab('Data').getAttribute('tabindex')).toBe('0')
  expect(tab('General').getAttribute('tabindex')).toBe('-1')
  await user.keyboard('{End}')
  expect(selected()).toEqual(['Configuration'])
  expect(document.activeElement).toBe(tab('Configuration'))
  await user.keyboard('{ArrowDown}')
  expect(selected()).toEqual(['General'])
  await user.keyboard('{ArrowUp}')
  expect(selected()).toEqual(['Configuration'])
  await user.keyboard('{Home}')
  expect(selected()).toEqual(['General'])
  expect(document.activeElement).toBe(tab('General'))
  expect(screen.getByRole('tabpanel', { name: 'General' })).toBeTruthy()
})

test('Should take the keyboard to a tab that is pressed, as browsers that do not focus a pressed button need', async () => {
  mount()
  screen.getByRole('radio', { name: 'English' }).focus()
  fireEvent.click(tab('Data'))
  expect(document.activeElement).toBe(tab('Data'))
  expect(selected()).toEqual(['Data'])
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' })
  expect(selected()).toEqual(['Alerts'])
})

test('Should remember the last section across openings', async () => {
  const first = mount()
  await first.user.click(tab('Alerts'))
  expect(localStorage.getItem('doji.settingsSection')).toBe('alerts')
  first.view.unmount()
  mount()
  expect(selected()).toEqual(['Alerts'])
  expect(document.activeElement).toBe(tab('Alerts'))
})

test('Should open on General when what was kept is not a section', () => {
  localStorage.setItem('doji.settingsSection', 'nonsense')
  mount()
  expect(selected()).toEqual(['General'])
})

test('Should close with Escape', async () => {
  const { handlers, user } = mount()
  await user.keyboard('{Escape}')
  expect(handlers.onClose).toHaveBeenCalledTimes(1)
})

test('Should close with Escape from a control inside it', async () => {
  const { handlers, user } = mount()
  screen.getByRole('radio', { name: 'English' }).focus()
  await user.keyboard('{Escape}')
  expect(handlers.onClose).toHaveBeenCalledTimes(1)
})

test('Should close with Escape when the focus has fallen on the page', async () => {
  const { handlers } = mount()
  ;(document.activeElement as HTMLElement).blur()
  expect(document.activeElement).toBe(document.body)
  fireEvent.keyDown(document.body, { key: 'Escape' })
  expect(handlers.onClose).toHaveBeenCalledTimes(1)
})

test('Should close with the cross', async () => {
  const { handlers, user } = mount()
  await user.click(screen.getByRole('button', { name: 'Close settings' }))
  expect(handlers.onClose).toHaveBeenCalledTimes(1)
})

test('Should close with a click on the backdrop, but not with one inside or one that began inside', async () => {
  const { handlers, user } = mount()
  const dialog = screen.getByRole('dialog', { name: 'Settings' })
  const backdrop = dialog.parentElement as HTMLElement
  await user.click(screen.getByRole('heading', { name: 'Settings' }))
  expect(handlers.onClose).not.toHaveBeenCalled()
  fireEvent.pointerDown(dialog)
  fireEvent.click(backdrop)
  expect(handlers.onClose).not.toHaveBeenCalled()
  await user.click(backdrop)
  expect(handlers.onClose).toHaveBeenCalledTimes(1)
})

test('Should keep Tab and Shift+Tab inside the dialog, past the radios at the end of General', async () => {
  const { user } = mount({ shortcuts: false })
  const close = screen.getByRole('button', { name: 'Close settings' })
  const checked = within(screen.getByRole('radiogroup', { name: 'Theme' }))
    .getAllByRole('radio')
    .find((radio) => (radio as HTMLInputElement).checked) as HTMLElement
  checked.focus()
  await user.tab()
  expect(document.activeElement).toBe(close)
  await user.tab({ shift: true })
  expect(document.activeElement).toBe(checked)
})

test('Should keep Tab and Shift+Tab inside the dialog in Configuration, which has a file input that is only clicked', async () => {
  const { user } = mount()
  await user.click(tab('Configuration'))
  const close = screen.getByRole('button', { name: 'Close settings' })
  const last = screen.getByRole('button', { name: 'Import settings…' })
  last.focus()
  await user.tab()
  expect(document.activeElement).toBe(close)
  await user.tab({ shift: true })
  expect(document.activeElement).toBe(last)
})

test('Should reach the section and its controls with Tab after the cross', async () => {
  const { user } = mount()
  expect(document.activeElement).toBe(tab('General'))
  await user.tab({ shift: true })
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close settings' }))
  await user.tab()
  expect(document.activeElement).toBe(tab('General'))
  await user.tab()
  expect(document.activeElement?.getAttribute('name')).toBe('language')
})

test('Should keep Escape and Delete pressed inside it from reaching the page', async () => {
  const { user } = mount()
  const heard = vi.fn()
  window.addEventListener('keydown', heard)
  await user.keyboard('{Delete}')
  await user.keyboard('{ArrowRight}')
  await user.keyboard('{Escape}')
  window.removeEventListener('keydown', heard)
  expect(heard).not.toHaveBeenCalled()
})

test('Should change the theme from General and show a swatch for each of the ten themes', async () => {
  const { handlers, user } = mount()
  const group = screen.getByRole('radiogroup', { name: 'Theme' })
  const radios = within(group).getAllByRole('radio')
  expect(THEME_OPTIONS).toHaveLength(10)
  expect(radios).toHaveLength(10)
  expect(group.querySelectorAll('span[aria-hidden="true"]')).toHaveLength(10)
  expect((within(group).getByRole('radio', { name: 'Midnight' }) as HTMLInputElement).checked).toBe(true)
  await user.click(within(group).getByRole('radio', { name: 'Dracula' }))
  expect(handlers.onTheme).toHaveBeenCalledWith('dracula')
  expect((within(group).getByRole('radio', { name: 'Dracula' }) as HTMLInputElement).checked).toBe(true)
})

test('Should apply a theme as the arrows reach it', async () => {
  const { handlers, user } = mount()
  within(screen.getByRole('radiogroup', { name: 'Theme' })).getByRole('radio', { name: 'Midnight' }).focus()
  await user.keyboard('{ArrowDown}')
  expect(handlers.onTheme).toHaveBeenCalledTimes(1)
})

test('Should change the language from General', async () => {
  const { handlers, user } = mount()
  await user.click(screen.getByRole('radio', { name: 'Español' }))
  expect(handlers.onLanguage).toHaveBeenCalledWith('es')
})

test('Should offer to open doji when the computer starts and connect the AI only in the desktop app', async () => {
  const desktop: DesktopApi = {
    startAtLogin: { get: async () => false, set: async (on) => on },
    menuTexts: async () => undefined,
    aiSetup: async () => ({ command: '/Applications/doji.app/Contents/MacOS/doji', args: ['--mcp'], system: 'macos', temporary: false }),
  }
  const app = mount({ desktop })
  expect(await screen.findByRole('checkbox', { name: 'Open doji when the computer starts' })).toBeTruthy()
  await app.user.click(tab('Accounts'))
  expect(await screen.findByText('Connect your AI')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy()
  app.view.unmount()

  mount()
  expect(screen.queryByRole('checkbox', { name: 'Open doji when the computer starts' })).toBeNull()
  await userEvent.click(tab('Accounts'))
  expect(screen.queryByText('Connect your AI')).toBeNull()
})

test('Should share the positions with the AI from Accounts', async () => {
  const { handlers, user } = mount()
  await user.click(tab('Accounts'))
  await user.click(screen.getByRole('checkbox', { name: 'Share positions with the AI' }))
  expect(handlers.onShareHoldings).toHaveBeenCalledWith(true)
})

test('Should offer the shortcuts from General', async () => {
  const { handlers, user } = mount()
  await user.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
  expect(handlers.onShowShortcuts).toHaveBeenCalledTimes(1)
})

test('Should not offer the shortcuts when there is nowhere to show them', () => {
  mount({ shortcuts: false })
  expect(screen.queryByRole('button', { name: 'Keyboard shortcuts' })).toBeNull()
})

test('Should keep Settings open when Escape closes the revoke window inside it', async () => {
  const { handlers, user } = mount({ google: SIGNED_IN })
  await user.click(tab('Accounts'))
  await user.click(await screen.findByRole('button', { name: 'Revoke access…' }))
  expect(screen.getByRole('dialog', { name: 'Revoke access?' })).toBeTruthy()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Revoke access?' })).toBeNull())
  expect(handlers.onClose).not.toHaveBeenCalled()
  expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy()
})

test('Should show the help of a row only when its info button is pressed', async () => {
  const { user } = mount()
  await user.click(tab('Data'))
  const info = await screen.findByRole('button', { name: 'About Twelve Data' })
  const help = screen.getByText(/^If Yahoo stops answering/)
  expect(info.getAttribute('aria-expanded')).toBe('false')
  expect(help.hasAttribute('hidden')).toBe(true)
  await user.click(info)
  expect(info.getAttribute('aria-expanded')).toBe('true')
  expect(help.hasAttribute('hidden')).toBe(false)
  await user.keyboard('{Enter}')
  expect(help.hasAttribute('hidden')).toBe(true)
})

test('Should show what each key and connection stands at in its row', async () => {
  const { user } = mount()
  await user.click(tab('Data'))
  const rows = await screen.findAllByRole('group')
  expect(rows.map((row) => within(row).getByText('Not set').textContent)).toEqual(['Not set', 'Not set', 'Not set'])
  await user.click(tab('Alerts'))
  expect(within(await screen.findByRole('group', { name: 'Telegram alerts' })).getByText('Not connected')).toBeTruthy()
})

test('Should be a section of its own box that scrolls and no taller than the dialog', () => {
  mount()
  const panel = screen.getByRole('tabpanel')
  expect(getComputedStyle(panel).overflowY).toBe('auto')
  expect(getComputedStyle(screen.getByRole('dialog')).overflow).toBe('hidden')
})
