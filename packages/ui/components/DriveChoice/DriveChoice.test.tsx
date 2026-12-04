import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { ThemeProvider } from 'styled-components'
import { expect, test, vi } from 'vitest'
import type { GoogleStatus } from '../../api/client'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { declared } from '../../test/styleRules'
import { themes } from '../../theme/tokens'
import { DriveChoice } from '.'

const CHOICE = {
  id: 'copy-1',
  local: { lists: 3, symbols: 24, drawings: 41, changedAt: '2026-11-29T09:10:00' },
  drive: { lists: 1, symbols: 1, drawings: 1, changedAt: null },
}
const CHOOSE: GoogleStatus = {
  configured: true,
  email: 'ana@example.com',
  sync: 'choose',
  signInUrl: null,
  lastSyncAt: null,
  choice: CHOICE,
  replacedRev: null,
  replaced: null,
  replacedAt: null,
  otherDoji: null,
}
const SYNCED: GoogleStatus = { ...CHOOSE, sync: 'idle', choice: null }

type Props = Parameters<typeof DriveChoice>[0]

const fakeApi = (over: Partial<NonNullable<Props['api']>> = {}) => ({
  choose: vi.fn(async () => SYNCED),
  signOut: vi.fn(async (): Promise<GoogleStatus> => ({ ...SYNCED, email: null, sync: 'signedOut' })),
  ...over,
})

const mount = (over: Partial<NonNullable<Props['api']>> = {}) => {
  const api = fakeApi(over)
  const told = vi.fn()
  const onClose = vi.fn()
  const element = (choice: Props['choice']) => (
    <ThemeProvider theme={themes.midnight}>
      <DriveChoice email="ana@example.com" choice={choice} onClose={onClose} told={told} api={api} />
    </ThemeProvider>
  )
  const view = render(element(CHOICE))
  return { ...view, api, told, onClose, user: userEvent.setup(), again: (choice: Props['choice']) => view.rerender(element(choice)) }
}

const dialog = () => screen.getByRole('dialog', { name: 'Which settings do you want to keep?' })
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement

test('Should compare the two copies in a modal window, with two answers of the same weight and a way out', () => {
  mount()
  expect(dialog().getAttribute('aria-modal')).toBe('true')
  expect(screen.getByText("Signed in as ana@example.com. Google Drive already has doji settings that are different from this computer's.")).toBeTruthy()
  expect(screen.getByText('This computer').parentElement?.textContent).toMatch(/^This computer3 lists, 24 symbols, 41 drawings · Nov 29, 2026, 9:10\sAM$/)
  expect(screen.getByText('Google Drive').parentElement?.textContent).toBe('Google Drive1 list, 1 symbol, 1 drawing')
  expect(screen.getByText('The other copy is kept as a backup.')).toBeTruthy()
  expect(screen.getAllByRole('button').map((found) => found.textContent)).toEqual(["Keep this computer's", "Use Google Drive's", 'Sign out of this computer'])
  expect(button("Keep this computer's").className).toBe(button("Use Google Drive's").className)
})

test('Should open with the keyboard on the window and on no answer, and keep it inside', async () => {
  const { user, api } = mount()
  expect(document.activeElement).toBe(dialog())
  await user.keyboard('{Enter} ')
  expect(api.choose).not.toHaveBeenCalled()
  await user.tab({ shift: true })
  expect(document.activeElement).toBe(button('Sign out of this computer'))
  await user.tab()
  expect(document.activeElement).toBe(button("Keep this computer's"))
  await user.tab({ shift: true })
  expect(document.activeElement).toBe(button('Sign out of this computer'))
})

test('Should close on Escape, saying which question was left unanswered', async () => {
  const { user, onClose, api } = mount()
  await user.keyboard('{Escape}')
  expect(onClose.mock.calls).toEqual([['copy-1']])
  expect(api.choose).not.toHaveBeenCalled()
})

test('Should stay on a press outside it', async () => {
  const { user, onClose } = mount()
  await user.click(dialog().parentElement as HTMLElement)
  expect(onClose).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(dialog())
})

test('Should take the keyboard back to the window when the question changes', async () => {
  const { again } = mount()
  button("Use Google Drive's").focus()
  again({ ...CHOICE })
  expect(document.activeElement).toBe(button("Use Google Drive's"))
  again({ ...CHOICE, id: 'copy-2', drive: { lists: 4, symbols: 9, drawings: 2, changedAt: null } })
  expect(document.activeElement).toBe(dialog())
  expect(screen.getByText('4 lists, 9 symbols, 2 drawings')).toBeTruthy()
})

test.each([
  ["Keep this computer's", 'local'],
  ["Use Google Drive's", 'drive'],
])('Should answer with %s, and tell what doji says', async (name, keep) => {
  const { user, api, told } = mount()
  await user.click(button(name))
  expect(vi.mocked(api.choose).mock.calls).toEqual([[keep, 'copy-1']])
  expect(told.mock.calls).toEqual([[SYNCED]])
})

test('Should sign out, and tell what doji says', async () => {
  const { user, api, told } = mount()
  await user.click(button('Sign out of this computer'))
  expect(api.signOut).toHaveBeenCalledTimes(1)
  expect(told.mock.calls[0][0].sync).toBe('signedOut')
})

test('Should take one answer at a time, and say when Google Drive could not be reached', async () => {
  let fail: () => void = () => undefined
  const choose = vi.fn(() => new Promise<GoogleStatus>((_done, reject) => (fail = () => reject(new Error('network')))))
  const { user, api, told } = mount({ choose })
  const keep = button("Keep this computer's")
  keep.focus()
  await user.keyboard('{Enter}{Enter}')
  expect(choose).toHaveBeenCalledTimes(1)
  expect(keep.disabled).toBe(false)
  expect(keep.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(keep)
  await user.click(button('Sign out of this computer'))
  expect(api.signOut).not.toHaveBeenCalled()
  await act(async () => fail())
  expect(screen.getByRole('alert').textContent).toBe('Could not reach Google Drive. Try again.')
  expect(keep.getAttribute('aria-disabled')).toBe('false')
  expect(told).not.toHaveBeenCalled()
})

const shownOver = (withControl: boolean) => {
  const element = (open: boolean) => (
    <ThemeProvider theme={themes.midnight}>
      <button type="button">Before</button>
      {withControl && (
        <button type="button" data-account-control>
          Account
        </button>
      )}
      {open && <DriveChoice email="ana@example.com" choice={CHOICE} onClose={vi.fn()} told={vi.fn()} api={fakeApi()} />}
    </ThemeProvider>
  )
  const view = render(<StrictMode>{element(false)}</StrictMode>)
  screen.getByRole('button', { name: 'Before' }).focus()
  view.rerender(<StrictMode>{element(true)}</StrictMode>)
  expect(document.activeElement).toBe(dialog())
  view.rerender(<StrictMode>{element(false)}</StrictMode>)
}

test.each([
  ['the account in the bar', true, 'Account'],
  ['where it was, with no account in the bar', false, 'Before'],
])('Should give the keyboard to %s on closing', (_name, withControl, home) => {
  shownOver(withControl)
  expect(document.activeElement).toBe(button(home))
})

test('Should set the two answers side by side, each as wide as the other', () => {
  mount()
  expect(declared(button("Keep this computer's"), 'flex')).toBe('1 1 0px')
  expect(declared(button("Keep this computer's"), 'padding')).toBe('0px 8px')
})

// The window is not a control: the ring is for what a key would press.
test('Should draw no ring around the window, which holds the keyboard as it opens', () => {
  mount()
  const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]) as CSSStyleRule[]
  const own = rules.filter((rule) => rule.selectorText?.endsWith(':focus-visible') && dialog().matches(rule.selectorText.replace(':focus-visible', '')))
  expect(own.map((rule) => rule.cssText).join()).toContain('outline-style: none')
})

test('Should keep Escape from closing what is under the window too', async () => {
  const under = vi.fn()
  window.addEventListener('keydown', under)
  const { user, onClose } = mount()
  await user.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(under).not.toHaveBeenCalled()
  await user.keyboard('a')
  expect(under).toHaveBeenCalledTimes(1)
  window.removeEventListener('keydown', under)
})

test('Should give the keyboard back to a window it came up over, and not to the bar behind that one', () => {
  const element = (open: boolean) => (
    <ThemeProvider theme={themes.midnight}>
      <button type="button" data-account-control>
        Account
      </button>
      <div role="dialog" aria-modal="true" aria-label="Symbol search">
        <input aria-label="Search" />
      </div>
      {open && <DriveChoice email="ana@example.com" choice={CHOICE} onClose={vi.fn()} told={vi.fn()} api={fakeApi()} />}
    </ThemeProvider>
  )
  const view = render(element(false))
  screen.getByRole('textbox').focus()
  view.rerender(element(true))
  expect(document.activeElement).toBe(dialog())
  view.rerender(element(false))
  expect(document.activeElement).toBe(screen.getByRole('textbox'))
})

test('Should ask in Spanish, with the counts and the date in Spanish', () => {
  render(
    <ThemeProvider theme={themes.midnight}>
      <LanguageProvider language="es">
        <DriveChoice email="ana@example.com" choice={CHOICE} onClose={vi.fn()} told={vi.fn()} api={fakeApi()} />
      </LanguageProvider>
    </ThemeProvider>,
  )
  expect(screen.getByRole('dialog', { name: '¿Qué ajustes quieres conservar?' })).toBeTruthy()
  expect(screen.getByText(/^3 listas, 24 símbolos, 41 dibujos · 29 nov 2026/)).toBeTruthy()
  expect(screen.getByText('1 lista, 1 símbolo, 1 dibujo')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Cerrar sesión en este ordenador' })).toBeTruthy()
})
