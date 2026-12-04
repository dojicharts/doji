import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { ThemeProvider } from 'styled-components'
import { afterEach, expect, onTestFinished, test, vi } from 'vitest'
import { DojiProvider } from '../../api/DojiContext'
import type { DesktopApi, GoogleApi, GoogleStatus } from '../../api/client'
import { createHttpClient } from '../../api/httpClient'
import { useDriveQuestion } from '../../hooks/useDriveQuestion'
import { useT } from '../../i18n/LanguageContext'
import { renderWithTheme } from '../../test/render'
import { declared } from '../../test/styleRules'
import { themes } from '../../theme/tokens'
import { leaveFor } from '../../domain/leaveFor'
import { GooglePanel } from './GooglePanel'

// jsdom goes nowhere.
vi.mock('../../domain/leaveFor', () => ({ leaveFor: vi.fn() }))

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
const SIGNED_IN: GoogleStatus = { ...SIGNED_OUT, email: 'ana@example.com', sync: 'idle', lastSyncAt: '2026-11-27T14:05:00' }
const WAITING: GoogleStatus = { ...SIGNED_OUT, sync: 'waiting', signInUrl: 'https://accounts.example/sign-in' }
const CHOOSE: GoogleStatus = {
  ...SIGNED_OUT,
  email: 'ana@example.com',
  sync: 'choose',
  choice: {
    id: 'copy-1',
    local: { lists: 3, symbols: 41, drawings: 12, changedAt: '2026-11-27T14:05:00' },
    drive: { lists: 1, symbols: 1, drawings: 1, changedAt: null },
  },
}

const fakeApi = (initial: GoogleStatus, over: Partial<GoogleApi> = {}) => {
  const box = { status: initial }
  const becomes = (next: GoogleStatus) => async () => (box.status = next)
  const api = {
    status: vi.fn(async () => box.status),
    signIn: vi.fn(async () => {
      box.status = WAITING
      return { url: 'https://accounts.example/sign-in' }
    }),
    syncNow: vi.fn(becomes(SIGNED_IN)),
    choose: vi.fn(becomes(SIGNED_IN)),
    signOut: vi.fn(becomes(SIGNED_OUT)),
    cancelSignIn: vi.fn(becomes(SIGNED_OUT)),
    revokeAccess: vi.fn(becomes(SIGNED_OUT)),
    arrival: vi.fn(async () => ({ email: null as string | null })),
    ...over,
  }
  return { api, box }
}

const mount = (status: GoogleStatus, over: Partial<GoogleApi> = {}, saveFirst?: () => Promise<boolean>) => {
  const leave = vi.fn()
  const setup = fakeApi(status, over)
  const view = renderWithTheme(<GooglePanel api={setup.api} leave={leave} saveFirst={saveFirst} />)
  return { ...setup, ...view, leave }
}

const UNFINISHED = "You didn't finish signing in."
const NOT_SAVED = 'Could not save your last changes, so doji did not go to Google. Try again.'

// As a browser does on showing a page again, as after "Back".
const comeBack = () => act(async () => void window.dispatchEvent(new Event('pageshow')))

const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
// The one button that syncs, whatever it is called by how things stand.
const syncing = () => screen.getByRole('button', { name: /^(Sync|Try) now$/ }) as HTMLButtonElement

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('Should show nothing when sign-in is not configured', async () => {
  const { api, container } = mount({ ...SIGNED_OUT, configured: false })
  await act(async () => undefined)
  expect(api.status).toHaveBeenCalled()
  expect(container.textContent).toBe('')
})

test('Should show nothing when the server cannot say how Google Drive stands', async () => {
  const status = vi.fn(async (): Promise<GoogleStatus> => {
    throw Object.assign(new Error('not_found'), { code: 'not_found' })
  })
  const { container } = mount(SIGNED_OUT, { status })
  await act(async () => undefined)
  expect(status).toHaveBeenCalled()
  expect(container.textContent).toBe('')
})

test('Should offer to sign in and take its own tab to Google', async () => {
  const { api, leave } = mount(SIGNED_OUT)
  expect(await screen.findByText('Keep your settings in your own Google Drive and use them on any computer. doji only sees the files it creates.')).toBeTruthy()
  expect(screen.getByText('Google Drive')).toBeTruthy()
  await userEvent.setup().click(button('Sign in with Google'))
  expect(api.signIn).toHaveBeenCalled()
  expect(leave.mock.calls).toEqual([['https://accounts.example/sign-in']])
  expect(screen.queryByRole('link')).toBeNull()
})

test('Should go to Google in the same tab, opening no other', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const { api } = fakeApi(SIGNED_OUT)
  renderWithTheme(<GooglePanel api={api} />)
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Sign in with Google' }))
  expect(vi.mocked(leaveFor).mock.calls).toEqual([['https://accounts.example/sign-in']])
  expect(open).not.toHaveBeenCalled()
})

test.each([
  ['Sign in with Google', SIGNED_OUT, ['save', 'ask', 'leave']],
  ['Sign in with Google', { ...SIGNED_IN, sync: 'expired' as const }, ['save', 'ask', 'leave']],
  ['Continue on Google', WAITING, ['save', 'leave']],
])('Should save what is pending, and wait for it, before leaving on %s', async (name, status, steps) => {
  const done: string[] = []
  let written: () => void = () => undefined
  const saveFirst = () =>
    new Promise<boolean>((answer) => {
      written = () => {
        done.push('save')
        answer(true)
      }
    })
  const signIn = vi.fn(async () => {
    done.push('ask')
    return { url: 'https://accounts.example/sign-in' }
  })
  const { leave } = mount(status, { signIn }, saveFirst)
  leave.mockImplementation(() => done.push('leave'))
  await userEvent.setup().click(await screen.findByRole('button', { name }))
  expect(done).toEqual([])
  expect(button(name).getAttribute('aria-disabled')).toBe('true')
  await act(async () => written())
  expect(done).toEqual(steps)
})

test.each([
  ['Sign in with Google', SIGNED_OUT],
  ['Sign in with Google', { ...SIGNED_IN, sync: 'expired' as const }],
  ['Continue on Google', WAITING],
])('Should stay, and say why, when what is pending cannot be saved before %s', async (name, status) => {
  const saveFirst = vi.fn(async () => false)
  const { api, leave } = mount(status, {}, saveFirst)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name }))
  expect((await screen.findByRole('alert')).textContent).toBe(NOT_SAVED)
  // No attempt to sign in is left behind.
  expect(api.signIn).not.toHaveBeenCalled()
  expect(leave).not.toHaveBeenCalled()
  expect(button(name).getAttribute('aria-disabled')).toBe('false')
  saveFirst.mockResolvedValue(true)
  await user.click(button(name))
  expect(leave).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('alert')).toBeNull()
})

test('Should bring the message of a save that fails into view, once, in a menu that does not show its end', async () => {
  const scroll = vi.fn()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll })
  onTestFinished(() => {
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
  })
  vi.useFakeTimers()
  mount(SIGNED_OUT, {}, async () => false)
  await advance(0)
  await act(async () => button('Sign in with Google').click())
  expect(scroll.mock.calls).toEqual([[{ block: 'nearest' }]])
  expect(scroll.mock.contexts[0]).toBe(screen.getByRole('alert'))
  // The looks that follow leave the menu to the person.
  await advance(5_000)
  expect(scroll).toHaveBeenCalledTimes(1)
})

test.each([
  ['Sign in with Google', SIGNED_OUT],
  ['Sign in with Google', { ...SIGNED_IN, sync: 'expired' as const }],
])('Should bring into view that Google could not be reached on %s', async (name, status) => {
  const scroll = vi.fn()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll })
  onTestFinished(() => {
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
  })
  mount(status, { signIn: () => Promise.reject(new Error('network')) })
  await userEvent.setup().click(await screen.findByRole('button', { name }))
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toBe('Could not reach Google Drive. Try again.')
  expect(scroll.mock.calls).toEqual([[{ block: 'nearest' }]])
  expect(scroll.mock.contexts[0]).toBe(alert)
})

test.each([
  [WAITING, UNFINISHED],
  [{ ...WAITING, signInUrl: null }, 'Signing in…'],
])('Should announce how an unfinished sign-in stands (%#)', async (status, text) => {
  mount(status)
  expect((await screen.findByRole('status')).textContent).toBe(text)
})

test('Should drop a look asked for before leaving for Google and answered on the way', async () => {
  vi.useFakeTimers()
  const { api } = mount(SIGNED_OUT)
  await advance(0)
  let late: () => void = () => undefined
  vi.mocked(api.status).mockImplementationOnce(() => new Promise<GoogleStatus>((done) => (late = () => done(WAITING))))
  await advance(1_000)
  await act(async () => button('Sign in with Google').click())
  await act(async () => late())
  expect(screen.queryByText(UNFINISHED)).toBeNull()
  expect(button('Sign in with Google')).toBeTruthy()
})

test('Should look again on coming back, though a look from before leaving never got its answer', async () => {
  vi.useFakeTimers()
  const { api } = mount(SIGNED_OUT)
  await advance(0)
  vi.mocked(api.status).mockImplementationOnce(() => new Promise<GoogleStatus>(() => undefined))
  await advance(1_000)
  await act(async () => button('Sign in with Google').click())
  await comeBack()
  expect(screen.getByText(UNFINISHED)).toBeTruthy()
})

test('Should give a second trip to Google its own ten seconds', async () => {
  vi.useFakeTimers()
  const { leave } = mount(SIGNED_OUT)
  await advance(0)
  await act(async () => button('Sign in with Google').click())
  await advance(1_000)
  await comeBack()
  await act(async () => button('Continue on Google').click())
  expect(leave).toHaveBeenCalledTimes(2)
  // Past the time the first trip would have given up.
  await advance(9_999)
  expect(button('Continue on Google').getAttribute('aria-disabled')).toBe('true')
  await advance(1)
  expect(button('Continue on Google').getAttribute('aria-disabled')).toBe('false')
})

test('Should continue on the Google page already asked for, without asking for another', async () => {
  const { api, leave } = mount({ ...WAITING, signInUrl: 'https://accounts.example/old' })
  expect(await screen.findByText(UNFINISHED)).toBeTruthy()
  await userEvent.setup().click(button('Continue on Google'))
  expect(leave.mock.calls).toEqual([['https://accounts.example/old']])
  expect(api.signIn).not.toHaveBeenCalled()
})

test('Should only say it is signing in while another page ends the sign-in', async () => {
  mount({ ...WAITING, signInUrl: null })
  expect(await screen.findByText('Signing in…')).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryByRole('link')).toBeNull()
})

test.each([
  ['Sign in with Google', SIGNED_OUT],
  ['Continue on Google', WAITING],
])('Should say nothing about the sign-in while the page is on its way to Google after %s', async (name, status) => {
  vi.useFakeTimers()
  const { api, leave } = mount(status)
  await advance(0)
  await act(async () => button(name).click())
  expect(leave).toHaveBeenCalledTimes(1)
  const looks = vi.mocked(api.status).mock.calls.length
  const shown = screen.getByText('Google Drive').parentElement?.textContent
  await advance(9_999)
  expect(api.status).toHaveBeenCalledTimes(looks)
  expect(screen.getByText('Google Drive').parentElement?.textContent).toBe(shown)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(button(name).disabled).toBe(false)
  expect(button(name).getAttribute('aria-disabled')).toBe('true')
  await act(async () => button(name).click())
  expect(leave).toHaveBeenCalledTimes(1)
})

test('Should not take a page on its way to Google for one that has not finished signing in', async () => {
  vi.useFakeTimers()
  let written: () => void = () => undefined
  const { api, box } = fakeApi(SIGNED_OUT)
  const saveFirst = () => new Promise<boolean>((answer) => (written = () => answer(true)))
  const view = (asking: boolean) => (
    <ThemeProvider theme={themes.midnight}>
      <GooglePanel api={api} asking={asking} leave={() => undefined} saveFirst={saveFirst} />
    </ThemeProvider>
  )
  const { rerender } = render(view(false))
  await advance(0)
  await act(async () => button('Sign in with Google').click())
  // The attempt is there before the page has heard of it.
  box.status = WAITING
  await advance(3_000)
  await act(async () => written())
  // Not even when the top bar learns something that makes the panel look.
  rerender(view(true))
  await advance(3_000)
  expect(screen.queryByText(UNFINISHED)).toBeNull()
  expect(button('Sign in with Google')).toBeTruthy()
})

test('Should wait as long as the save takes before counting the time it has to leave', async () => {
  vi.useFakeTimers()
  let written: () => void = () => undefined
  const saveFirst = () => new Promise<boolean>((answer) => (written = () => answer(true)))
  const { api, leave } = mount(SIGNED_OUT, {}, saveFirst)
  await advance(0)
  await act(async () => button('Sign in with Google').click())
  await advance(60_000)
  expect(button('Sign in with Google').getAttribute('aria-disabled')).toBe('true')
  expect(api.status).toHaveBeenCalledTimes(1)
  await act(async () => written())
  expect(leave).toHaveBeenCalledTimes(1)
  await advance(9_999)
  expect(api.status).toHaveBeenCalledTimes(1)
  await advance(1)
  expect(screen.getByText(UNFINISHED)).toBeTruthy()
})

test.each([
  ['the page is shown again, as after going back', () => comeBack()],
  ['it has not left after ten seconds', () => advance(10_000)],
])('Should show the sign-in as unfinished, with both ways to go on, once %s', async (_name, happens) => {
  vi.useFakeTimers()
  const { leave } = mount(SIGNED_OUT)
  await advance(0)
  await act(async () => button('Sign in with Google').click())
  expect(screen.queryByText(UNFINISHED)).toBeNull()
  await happens()
  expect(screen.getByText(UNFINISHED)).toBeTruthy()
  expect(button('Continue on Google').getAttribute('aria-disabled')).toBe('false')
  expect(button('Cancel').getAttribute('aria-disabled')).toBe('false')
  await act(async () => button('Continue on Google').click())
  expect(leave).toHaveBeenCalledTimes(2)
})

test('Should look every second while it is open, through the sign-in and after it', async () => {
  vi.useFakeTimers()
  const { api, box } = mount(WAITING)
  const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))
  await wait(0)
  expect(api.status).toHaveBeenCalledTimes(1)
  await wait(999)
  expect(api.status).toHaveBeenCalledTimes(1)
  await wait(1)
  expect(api.status).toHaveBeenCalledTimes(2)
  box.status = { ...SIGNED_IN, sync: 'syncing' }
  await wait(1_000)
  expect(screen.getByText('Syncing…')).toBeTruthy()
  box.status = SIGNED_IN
  await wait(1_000)
  expect(screen.getByText('ana@example.com')).toBeTruthy()
  await wait(999)
  expect(api.status).toHaveBeenCalledTimes(4)
  await wait(1)
  expect(api.status).toHaveBeenCalledTimes(5)
})

test('Should keep looking after a check fails, and stop when the menu closes', async () => {
  vi.useFakeTimers()
  const { api, box, unmount } = mount(WAITING)
  const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))
  await wait(0)
  vi.mocked(api.status).mockRejectedValueOnce(new Error('sin servidor'))
  await wait(1_000)
  expect(screen.getByText(UNFINISHED)).toBeTruthy()
  box.status = { ...WAITING, signInUrl: null }
  await wait(1_000)
  expect(screen.queryByRole('button', { name: 'Continue on Google' })).toBeNull()
  unmount()
  await wait(10_000)
  expect(api.status).toHaveBeenCalledTimes(3)
})

test('Should show the account, the last sync, and sync or sign out', async () => {
  const { api } = mount(SIGNED_IN)
  expect(await screen.findByText('ana@example.com')).toBeTruthy()
  expect(screen.getByText('A')).toBeTruthy()
  expect(screen.getByRole('status').textContent).toMatch(/^Synced · Nov 27, 2026, 2:05\sPM$/)
  const user = userEvent.setup()
  await user.click(button('Sync now'))
  expect(api.syncNow).toHaveBeenCalled()
  await user.click(button('Sign out of this computer'))
  expect(api.signOut).toHaveBeenCalled()
  expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeTruthy()
})

test.each([
  [{ ...SIGNED_IN, lastSyncAt: null }, 'Not synced yet', null, 'Sync now'],
  [{ ...SIGNED_IN, sync: 'offline' as const }, 'Offline', 'Offline. Your changes stay on this computer and doji will try again.', 'Try now'],
  [{ ...SIGNED_IN, sync: 'failed' as const }, 'Not syncing', 'Google Drive is not answering. doji will try again.', 'Try now'],
  [{ ...SIGNED_IN, sync: 'held' as const }, 'Not syncing', 'Not syncing: doji cannot read state.json.', 'Sync now'],
])('Should say how the sync stands (%#)', async (status, line, sentence, name) => {
  const { api } = mount(status)
  expect((await screen.findByRole('status')).textContent).toBe(line)
  if (sentence) expect(screen.getByText(sentence)).toBeTruthy()
  expect(button(name).getAttribute('aria-disabled')).toBe('false')
  expect(screen.queryByRole('alert')).toBeNull()
  await userEvent.setup().click(button(name))
  expect(api.syncNow).toHaveBeenCalledTimes(1)
})

test('Should not offer to sync while it is syncing', async () => {
  const { api } = mount({ ...SIGNED_IN, sync: 'syncing' })
  expect(await screen.findByText('Syncing…')).toBeTruthy()
  expect(button('Sync now').getAttribute('aria-disabled')).toBe('true')
  expect(button('Sign out of this computer').getAttribute('aria-disabled')).toBe('false')
  await userEvent.setup().click(button('Sync now'))
  expect(api.syncNow).not.toHaveBeenCalled()
})

test('Should ask which copy to keep, describing both', async () => {
  mount(CHOOSE)
  expect(
    await screen.findByText("Google Drive already has doji settings that are different from this computer's. Which do you want to keep?"),
  ).toBeTruthy()
  expect(screen.getByText(/^This computer: 3 lists, 41 symbols, 12 drawings · Nov 27, 2026, 2:05\sPM$/)).toBeTruthy()
  expect(screen.getByText('Google Drive: 1 list, 1 symbol, 1 drawing')).toBeTruthy()
  expect(screen.getByText('The other copy is kept as a backup.')).toBeTruthy()
})

test('Should say whose account is asking and let the person leave without choosing', async () => {
  const { api } = mount(CHOOSE)
  expect(await screen.findByText('Signed in as ana@example.com.')).toBeTruthy()
  await userEvent.setup().click(button('Sign out of this computer'))
  expect(api.signOut).toHaveBeenCalled()
  expect(api.choose).not.toHaveBeenCalled()
  expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeTruthy()
})

test.each([
  ["Keep this computer's", 'local'],
  ["Use Google Drive's", 'drive'],
] as const)('Should keep the copy chosen with %s', async (name, keep) => {
  const { api } = mount(CHOOSE)
  await userEvent.setup().click(await screen.findByRole('button', { name }))
  expect(api.choose).toHaveBeenCalledWith(keep, 'copy-1')
  expect(await screen.findByRole('button', { name: 'Sync now' })).toBeTruthy()
  expect(screen.queryByRole('button', { name })).toBeNull()
})

test('Should say when the sign-in expired and offer to sign in again or out', async () => {
  const { api, leave } = mount({ ...SIGNED_IN, sync: 'expired' })
  expect(await screen.findByText('Your Google sign-in expired. Sign in again to keep syncing.')).toBeTruthy()
  expect(button('Sign out of this computer')).toBeTruthy()
  await userEvent.setup().click(button('Sign in with Google'))
  expect(api.signIn).toHaveBeenCalled()
  expect(leave).toHaveBeenCalled()
  expect(button('Sign out of this computer').getAttribute('aria-disabled')).toBe('true')
})

test('Should say when it could not reach Google Drive', async () => {
  const { leave } = mount(SIGNED_OUT, {
    signIn: vi.fn(async (): Promise<{ url: string }> => {
      throw Object.assign(new Error('network'), { code: 'network' })
    }),
  })
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Sign in with Google' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Could not reach Google Drive. Try again.')
  expect(leave).not.toHaveBeenCalled()
  expect(button('Sign in with Google').disabled).toBe(false)
  expect(button('Sign in with Google').getAttribute('aria-disabled')).toBe('false')
})

test('Should let the buttons of the question move to another line rather than break their text', async () => {
  mount(CHOOSE)
  const row = (await screen.findByRole('button', { name: 'Sign out of this computer' })).parentElement as HTMLElement
  expect(getComputedStyle(row).flexWrap).toBe('wrap')
})

test('Should say it is syncing from the moment sync is asked for until Google answers', async () => {
  let answer: (status: GoogleStatus) => void = () => undefined
  const syncNow = vi.fn(() => new Promise<GoogleStatus>((done) => (answer = done)))
  mount({ ...SIGNED_IN, sync: 'offline' }, { syncNow })
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Try now' }))
  expect(screen.getByRole('status').textContent).toBe('Syncing…')
  expect(button('Sync now').getAttribute('aria-disabled')).toBe('true')
  expect(button('Sign out of this computer').getAttribute('aria-disabled')).toBe('true')
  await user.click(button('Sync now'))
  expect(syncNow).toHaveBeenCalledTimes(1)
  await act(async () => answer({ ...SIGNED_IN, sync: 'failed' }))
  expect(screen.getByRole('status').textContent).toBe('Not syncing')
  expect(button('Try now').getAttribute('aria-disabled')).toBe('false')
})

test('Should keep the keyboard on Sync now while it syncs', async () => {
  mount(SIGNED_IN, { syncNow: vi.fn(() => new Promise<GoogleStatus>(() => undefined)) })
  const sync = await screen.findByRole('button', { name: 'Sync now' })
  const user = userEvent.setup()
  sync.focus()
  await user.keyboard('{Enter}')
  expect(button('Sync now').disabled).toBe(false)
  expect(document.activeElement).toBe(sync)
})

test('Should stop saying it is syncing when the request fails', async () => {
  const syncNow = vi.fn(async (): Promise<GoogleStatus> => {
    throw Object.assign(new Error('network'), { code: 'network' })
  })
  mount(SIGNED_IN, { syncNow })
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Sync now' }))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.getByRole('status').textContent).toMatch(/^Synced · /)
})

test('Should keep the keyboard on Cancel while it is under way', async () => {
  const cancelSignIn = vi.fn(() => new Promise<GoogleStatus>(() => undefined))
  mount(WAITING, { cancelSignIn })
  const cancel = await screen.findByRole('button', { name: 'Cancel' })
  const user = userEvent.setup()
  cancel.focus()
  await user.keyboard('{Enter}')
  expect(button('Cancel').disabled).toBe(false)
  expect(cancel.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(cancel)
  await user.keyboard('{Enter}')
  expect(cancelSignIn).toHaveBeenCalledTimes(1)
})

test('Should forget the sign-in under way on Cancel, and put the keyboard on Sign in with Google', async () => {
  const { api, leave } = mount(WAITING)
  await pressByKeyboard('Cancel')
  expect(api.cancelSignIn).toHaveBeenCalledTimes(1)
  expect(document.activeElement).toBe(await screen.findByRole('button', { name: 'Sign in with Google' }))
  expect(screen.queryByText(UNFINISHED)).toBeNull()
  expect(leave).not.toHaveBeenCalled()
  expect(api.signIn).not.toHaveBeenCalled()
})

test('Should show the new question when Drive changed since the one that was answered', async () => {
  const newer: GoogleStatus = {
    ...CHOOSE,
    choice: { id: 'copy-2', local: CHOOSE.choice!.local, drive: { lists: 4, symbols: 9, drawings: 2, changedAt: null } },
  }
  const choose = vi.fn(async () => newer)
  mount(CHOOSE, { choose })
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: "Use Google Drive's" }))
  expect(await screen.findByText('Google Drive: 4 lists, 9 symbols, 2 drawings')).toBeTruthy()
  await user.click(button("Use Google Drive's"))
  expect(choose.mock.calls).toEqual([
    ['drive', 'copy-1'],
    ['drive', 'copy-2'],
  ])
})

const NEWER = 'Another of your computers has a newer doji. Update this one so it shows everything.'
const OLDER = 'Another of your computers has an older doji. Update it: until then it can drop what it does not know.'

test.each([
  ['newer', SIGNED_IN, NEWER],
  ['older', SIGNED_IN, OLDER],
  ['newer', CHOOSE, NEWER],
  ['older', { ...SIGNED_IN, sync: 'offline' as const }, OLDER],
  ['newer', { ...SIGNED_IN, sync: 'held' as const }, NEWER],
] as const)('Should say that another computer has a %s doji (%#)', async (otherDoji, status, text) => {
  mount({ ...status, otherDoji })
  expect(await screen.findByText(text)).toBeTruthy()
})

test.each([
  ['all have the same version', SIGNED_IN],
  ['the sign-in expired', { ...SIGNED_IN, sync: 'expired' as const, otherDoji: 'older' as const }],
])('Should say nothing about versions when %s', async (_name, status) => {
  mount(status)
  await screen.findByText('Google Drive')
  expect(screen.queryByText(/^Another of your computers/)).toBeNull()
})

// The panel as it stands in the app, beside the notice of the top bar.
const WithNotice = ({ api }: { api: GoogleApi }) => {
  const t = useT()
  const drive = useDriveQuestion(1, undefined, api)
  return (
    <>
      <p data-testid="notice">{drive.notice && t(drive.notice.key)}</p>
      <GooglePanel api={api} asking={drive.asking} told={drive.told} />
    </>
  )
}

const notice = () => screen.getByTestId('notice').textContent

test('Should show a question that comes up while it is open', async () => {
  vi.useFakeTimers()
  const { api, box } = fakeApi(SIGNED_IN)
  renderWithTheme(<WithNotice api={api} />)
  const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))
  await wait(0)
  box.status = CHOOSE
  await wait(60_000)
  expect(notice()).toBe('Google Drive differs. Choose in Settings.')
  expect(button("Keep this computer's")).toBeTruthy()
})

test.each(["Keep this computer's", "Use Google Drive's", 'Sign out of this computer'])(
  'Should take the notice off the top bar at once after %s',
  async (name) => {
    const { api } = fakeApi(CHOOSE)
    renderWithTheme(<WithNotice api={api} />)
    const pressed = await screen.findByRole('button', { name })
    await waitFor(() => expect(notice()).toBe('Google Drive differs. Choose in Settings.'))
    await userEvent.setup().click(pressed)
    // Well before the ten seconds after which the top bar would ask again on its own.
    await waitFor(() => expect(notice()).toBe(''))
  },
)

test.each([
  ['turns the wheel', (menu: Element) => fireEvent.wheel(menu)],
  ['touches it', (menu: Element) => fireEvent.touchStart(menu)],
  ['presses on it', (menu: Element) => fireEvent.pointerDown(menu)],
  ['clicks its scroll bar', (menu: Element) => fireEvent.mouseDown(menu)],
  ['uses the keyboard in it', (menu: Element) => fireEvent.keyDown(menu, { key: 'PageUp' })],
])('Should bring a question back into view as what is above it fills in, until the person %s', async (_name, use) => {
  const scroll = vi.fn()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll })
  try {
    mount(CHOOSE)
    // The row of buttons, the question and the panel stand between the button and the menu.
    const menu = (await screen.findByRole('button', { name: "Keep this computer's" })).parentElement?.parentElement
      ?.parentElement?.parentElement as HTMLElement
    // A section above that comes late, as that of Telegram.
    const fillIn = () => act(async () => void menu.prepend(document.createElement('div')))
    expect(scroll).toHaveBeenCalledTimes(1)
    await fillIn()
    expect(scroll).toHaveBeenCalledTimes(2)
    use(menu)
    await fillIn()
    expect(scroll).toHaveBeenCalledTimes(2)
  } finally {
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
  }
})

test('Should bring a question into view once, when it shows up', async () => {
  const scroll = vi.fn()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll })
  try {
    vi.useFakeTimers()
    // The answer comes too late, and the question is asked again.
    const again = { ...CHOOSE, choice: { ...CHOOSE.choice!, id: 'copy-2' } }
    const { api, box } = fakeApi(SIGNED_IN, { choose: vi.fn(async () => again) })
    renderWithTheme(<WithNotice api={api} />)
    const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))
    await wait(0)
    expect(scroll).not.toHaveBeenCalled()
    box.status = CHOOSE
    await wait(60_000)
    expect(scroll.mock.calls).toEqual([[{ block: 'nearest' }]])
    expect(scroll.mock.contexts[0]).toBe(button("Keep this computer's").parentElement?.parentElement)
    // The menu stays where the person put it.
    await act(async () => button("Keep this computer's").click())
    expect(api.choose).toHaveBeenCalled()
    expect(scroll).toHaveBeenCalledTimes(1)
  } finally {
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
  }
})

const advance = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))

// The panel as the top bar renders it before and after learning of a question.
const panelWhen = (api: GoogleApi, asking: boolean) => (
  <ThemeProvider theme={themes.midnight}>
    <GooglePanel api={api} asking={asking} />
  </ThemeProvider>
)

const OFFLINE: GoogleStatus = { ...SIGNED_IN, sync: 'offline' }
const EXPIRED: GoogleStatus = { ...SIGNED_IN, sync: 'expired' }

test('Should take Offline away when the connection is back, without reopening', async () => {
  vi.useFakeTimers()
  const { box } = mount(OFFLINE)
  await advance(0)
  expect(screen.getByRole('status').textContent).toBe('Offline')
  box.status = SIGNED_IN
  await advance(1_000)
  expect(screen.getByRole('status').textContent).toMatch(/^Synced · /)
  box.status = OFFLINE
  await advance(1_000)
  expect(screen.getByRole('status').textContent).toBe('Offline')
})

test('Should say it is syncing within a second of doji saying so', async () => {
  vi.useFakeTimers()
  const { box } = mount(SIGNED_IN)
  await advance(0)
  box.status = { ...SIGNED_IN, sync: 'syncing' }
  await advance(1_000)
  expect(screen.getByRole('status').textContent).toBe('Syncing…')
})

test('Should not look again while a look is still unanswered', async () => {
  vi.useFakeTimers()
  const { api } = mount(SIGNED_IN)
  await advance(0)
  let late: () => void = () => undefined
  vi.mocked(api.status).mockImplementationOnce(() => new Promise<GoogleStatus>((done) => (late = () => done(OFFLINE))))
  await advance(10_000)
  expect(api.status).toHaveBeenCalledTimes(2)
  await act(async () => late())
  expect(screen.getByRole('status').textContent).toBe('Offline')
  await advance(1_000)
  expect(api.status).toHaveBeenCalledTimes(3)
})

test('Should go on looking after an action, though a look from before it is still unanswered', async () => {
  vi.useFakeTimers()
  const { api } = mount(SIGNED_IN)
  await advance(0)
  vi.mocked(api.status).mockImplementationOnce(() => new Promise<GoogleStatus>(() => undefined))
  await advance(1_000)
  await act(async () => button('Sign out of this computer').click())
  await advance(1_000)
  expect(api.status).toHaveBeenCalledTimes(3)
})

test('Should not look while the page is hidden, unless something is under way', async () => {
  vi.useFakeTimers()
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  const { api, box } = mount(SIGNED_IN)
  await advance(0)
  await advance(60_000)
  expect(api.status).toHaveBeenCalledTimes(1)
  visibility.mockReturnValue('visible')
  box.status = WAITING
  await advance(1_000)
  expect(api.status).toHaveBeenCalledTimes(2)
  // A sign-in may go on in another tab, which hides this one.
  visibility.mockReturnValue('hidden')
  await advance(1_000)
  expect(api.status).toHaveBeenCalledTimes(3)
})

test.each([
  ['before an action', true],
  ['while an action was under way', false],
])('Should ignore an answer asked for %s', async (_name, before) => {
  vi.useFakeTimers()
  let signedOut: () => void = () => undefined
  const signOut = vi.fn(() => new Promise<GoogleStatus>((done) => (signedOut = () => done(SIGNED_OUT))))
  const { api } = mount(SIGNED_IN, { signOut })
  await advance(0)
  let late: () => void = () => undefined
  const askAndHold = async () => {
    vi.mocked(api.status).mockImplementationOnce(() => new Promise<GoogleStatus>((done) => (late = () => done(SIGNED_IN))))
    await advance(1_000)
    expect(api.status).toHaveBeenCalledTimes(2)
  }
  if (before) await askAndHold()
  await act(async () => button('Sign out of this computer').click())
  if (!before) await askAndHold()
  await act(async () => signedOut())
  await act(async () => late())
  expect(screen.queryByRole('button', { name: 'Sign out of this computer' })).toBeNull()
  expect(button('Sign in with Google')).toBeTruthy()
})

test('Should ignore an answer asked for before an action that arrives while it is under way', async () => {
  vi.useFakeTimers()
  const { api } = mount(SIGNED_IN, { signOut: vi.fn(() => new Promise<GoogleStatus>(() => undefined)) })
  await advance(0)
  let late: () => void = () => undefined
  vi.mocked(api.status).mockImplementationOnce(() => new Promise<GoogleStatus>((done) => (late = () => done(OFFLINE))))
  await advance(1_000)
  await act(async () => button('Sign out of this computer').click())
  await act(async () => late())
  expect(screen.getByRole('status').textContent).toMatch(/^Synced · /)
})

test('Should ignore an answer asked for before the top bar learnt of a question', async () => {
  const { api } = fakeApi(CHOOSE)
  let late: () => void = () => undefined
  vi.mocked(api.status).mockImplementationOnce(() => new Promise<GoogleStatus>((done) => (late = () => done(SIGNED_IN))))
  const { rerender } = render(panelWhen(api, false))
  rerender(panelWhen(api, true))
  expect(await screen.findByRole('button', { name: "Keep this computer's" })).toBeTruthy()
  await act(async () => late())
  expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull()
})

test('Should not go on asking when sign-in is not configured', async () => {
  vi.useFakeTimers()
  const { api } = mount({ ...SIGNED_OUT, configured: false })
  await advance(0)
  await advance(60_000)
  expect(api.status).toHaveBeenCalledTimes(1)
})

test('Should keep the time of the last sync true without announcing it', async () => {
  vi.useFakeTimers()
  const { box } = mount(SIGNED_IN)
  await advance(0)
  box.status = { ...SIGNED_IN, lastSyncAt: '2026-11-27T14:06:00' }
  await advance(1_000)
  const status = screen.getByRole('status')
  expect(status.textContent).toMatch(/^Synced · Nov 27, 2026, 2:06\sPM$/)
  expect(status.querySelector('[aria-live="off"]')?.textContent).toMatch(/^Nov 27, 2026, 2:06\sPM$/)
})

const signInButton = () => screen.findByRole('button', { name: 'Sign in with Google' })
const syncButton = () => screen.findByRole('button', { name: 'Sync now' })
const questionBox = () =>
  screen.findByRole('group', {
    name: "Google Drive already has doji settings that are different from this computer's. Which do you want to keep?",
  })

const pressByKeyboard = async (name: string) => {
  const user = userEvent.setup()
  ;(await screen.findByRole('button', { name })).focus()
  await user.keyboard('{Enter}')
  return user
}

test.each([
  ['signing out', SIGNED_IN, 'Sign out of this computer', {}, signInButton],
  ['signing out once the sign-in expired', EXPIRED, 'Sign out of this computer', {}, signInButton],
  ['signing out instead of choosing', CHOOSE, 'Sign out of this computer', {}, signInButton],
  ["keeping this computer's copy", CHOOSE, "Keep this computer's", {}, syncButton],
  ["taking Google Drive's copy", CHOOSE, "Use Google Drive's", {}, syncButton],
  ['a sync that finds the sign-in expired', SIGNED_IN, 'Sync now', { syncNow: async () => EXPIRED }, signInButton],
] as const)('Should keep the keyboard in the panel after %s', async (_name, status, name, over, home) => {
  mount(status, over)
  const pressed = await screen.findByRole('button', { name })
  await pressByKeyboard(name)
  await waitFor(() => expect(pressed.isConnected).toBe(false))
  expect(document.activeElement).toBe(await home())
})

test.each([
  ['signing in', SIGNED_OUT],
  ['signing in again', EXPIRED],
])('Should keep the keyboard on the button on the way to Google, and in the panel on coming back from %s', async (_name, status) => {
  const signIn = vi.fn(async () => ({ url: 'https://accounts.example/sign-in' }))
  const { box } = mount(status, { signIn })
  const pressed = await screen.findByRole('button', { name: 'Sign in with Google' })
  const user = await pressByKeyboard('Sign in with Google')
  expect(document.activeElement).toBe(pressed)
  expect(button('Sign in with Google').disabled).toBe(false)
  await user.keyboard('{Enter}')
  expect(signIn).toHaveBeenCalledTimes(1)
  box.status = WAITING
  await comeBack()
  expect(pressed.isConnected).toBe(false)
  expect(document.activeElement).toBe(button('Continue on Google'))
})

test('Should put the keyboard on the question, and on no answer to it, when a sync ends in one', async () => {
  const { api } = mount(SIGNED_IN, { syncNow: vi.fn(async () => CHOOSE) })
  const user = await pressByKeyboard('Sync now')
  const question = await questionBox()
  expect(document.activeElement).toBe(question)
  await user.keyboard('{Enter}')
  expect(api.choose).not.toHaveBeenCalled()
})

test('Should keep the keyboard in the panel when the view changes on its own', async () => {
  vi.useFakeTimers()
  const { box } = mount(WAITING)
  await advance(0)
  button('Continue on Google').focus()
  box.status = { ...WAITING, signInUrl: null }
  await advance(1_000)
  expect(document.activeElement).toBe(screen.getByText('Signing in…'))
  box.status = SIGNED_IN
  await advance(1_000)
  expect(document.activeElement).toBe(button('Sync now'))
  box.status = CHOOSE
  await advance(1_000)
  expect(document.activeElement).toBe(screen.getByRole('group'))
})

test('Should leave the keyboard on a button that stays as the view changes', async () => {
  vi.useFakeTimers()
  const { box } = mount(SIGNED_IN)
  await advance(0)
  button('Sign out of this computer').focus()
  box.status = OFFLINE
  await advance(1_000)
  expect(screen.getByRole('status').textContent).toBe('Offline')
  expect(document.activeElement).toBe(button('Sign out of this computer'))
})

test.each([
  ['on nothing', () => undefined],
  ['elsewhere', () => screen.getByRole('textbox').focus()],
])('Should leave the keyboard where it is, %s, when the view changes', async (_name, go) => {
  vi.useFakeTimers()
  const { api, box } = fakeApi(SIGNED_IN)
  renderWithTheme(
    <>
      <input aria-label="Elsewhere" />
      <GooglePanel api={api} />
    </>,
  )
  await advance(0)
  go()
  const was = document.activeElement
  box.status = CHOOSE
  await advance(1_000)
  expect(button("Keep this computer's")).toBeTruthy()
  expect(document.activeElement).toBe(was)
})

test('Should leave the keyboard where it was moved to while an action was under way', async () => {
  let signedOut: () => void = () => undefined
  const signOut = vi.fn(() => new Promise<GoogleStatus>((done) => (signedOut = () => done(SIGNED_OUT))))
  const { api } = fakeApi(SIGNED_IN, { signOut })
  renderWithTheme(
    <>
      <input aria-label="Elsewhere" />
      <GooglePanel api={api} />
    </>,
  )
  await pressByKeyboard('Sign out of this computer')
  screen.getByRole('textbox').focus()
  await act(async () => signedOut())
  expect(await signInButton()).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('textbox'))
})

test.each([
  ['Sign out of this computer', SIGNED_IN, 'signOut'],
  ["Keep this computer's", CHOOSE, 'choose'],
  ["Use Google Drive's", CHOOSE, 'choose'],
] as const)('Should keep the keyboard on %s while it is under way, and if it fails', async (name, status, action) => {
  let fail: () => void = () => undefined
  const work = vi.fn(() => new Promise<GoogleStatus>((_done, reject) => (fail = () => reject(new Error('network')))))
  mount(status, { [action]: work })
  const user = await pressByKeyboard(name)
  const pressed = button(name)
  expect(pressed.disabled).toBe(false)
  expect(pressed.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(pressed)
  await user.keyboard('{Enter}')
  expect(work).toHaveBeenCalledTimes(1)
  await act(async () => fail())
  expect(screen.getByRole('alert')).toBeTruthy()
  expect(pressed.getAttribute('aria-disabled')).toBe('false')
  expect(document.activeElement).toBe(pressed)
})

const ANOTHER: GoogleStatus = { ...CHOOSE, choice: { ...CHOOSE.choice!, id: 'copy-2', drive: { lists: 4, symbols: 9, drawings: 2, changedAt: null } } }

test('Should answer the question the person read, though doji has another by then', async () => {
  vi.useFakeTimers()
  const { api, box } = mount(CHOOSE)
  await advance(0)
  box.status = ANOTHER
  await advance(30_000)
  expect(screen.getByText('Google Drive: 1 list, 1 symbol, 1 drawing')).toBeTruthy()
  await act(async () => button("Use Google Drive's").click())
  expect(api.choose).toHaveBeenCalledWith('drive', 'copy-1')
})

test.each(["Keep this computer's", "Use Google Drive's"])('Should put the keyboard on the new question when %s comes too late', async (name) => {
  const choose = vi.fn(async () => ANOTHER)
  mount(CHOOSE, { choose })
  const user = await pressByKeyboard(name)
  expect(await screen.findByText('Google Drive: 4 lists, 9 symbols, 2 drawings')).toBeTruthy()
  expect(document.activeElement).toBe(await questionBox())
  await user.keyboard('{Enter}')
  expect(choose).toHaveBeenCalledTimes(1)
})

test('Should take the question away when it is answered elsewhere', async () => {
  vi.useFakeTimers()
  const { api, box } = fakeApi(CHOOSE)
  renderWithTheme(<WithNotice api={api} />)
  await advance(0)
  box.status = SIGNED_IN
  await advance(10_000)
  expect(notice()).toBe('')
  expect(button('Sync now')).toBeTruthy()
})

test('Should leave the keyboard on the button while the question is the same', async () => {
  // A new object each time, as the client gives: the same one would not be taken for news.
  const { api } = fakeApi(CHOOSE, { status: vi.fn(async () => ({ ...CHOOSE })) })
  const { rerender } = render(panelWhen(api, false))
  const keep = await screen.findByRole('button', { name: "Keep this computer's" })
  keep.focus()
  rerender(panelWhen(api, true))
  await act(async () => undefined)
  expect(api.status).toHaveBeenCalledTimes(2)
  expect(document.activeElement).toBe(keep)
})

test.each([
  ['the settings in step', SIGNED_IN, () => button('Sync now')],
  ['a newer question', ANOTHER, () => screen.getByRole('group')],
])('Should say it is syncing while an answer is under way, and then show %s', async (_name, outcome, home) => {
  vi.useFakeTimers()
  let answer: () => void = () => undefined
  const choose = vi.fn(() => new Promise<GoogleStatus>((done) => (answer = () => done(outcome))))
  const { box } = mount(CHOOSE, { choose })
  await advance(0)
  const keep = button("Keep this computer's")
  keep.focus()
  await act(async () => keep.click())
  box.status = { ...SIGNED_IN, sync: 'syncing' }
  await advance(1_000)
  expect(screen.getByRole('status').textContent).toBe('Syncing…')
  expect(document.activeElement).toBe(button('Sync now'))
  box.status = outcome
  await act(async () => answer())
  expect(document.activeElement).toBe(home())
})

test('Should describe the question with the two copies it compares', async () => {
  mount(CHOOSE)
  const question = await screen.findByRole('group')
  const description = question.getAttribute('aria-describedby')?.split(' ').map((id) => document.getElementById(id)?.textContent)
  expect(description).toHaveLength(2)
  expect(description?.[0]).toMatch(/^This computer: 3 lists, 41 symbols, 12 drawings · Nov 27, 2026, 2:05\sPM$/)
  expect(description?.[1]).toBe('Google Drive: 1 list, 1 symbol, 1 drawing')
})

// Where a button starts and how far the menu is scrolled, by whether the long line of "Offline" shows above the button.
type Layout = { buttonTop?: (offline: boolean) => number; scrolled?: (offline: boolean) => number }

// jsdom lays nothing out. This stands for a menu 100 high around buttons 26 high.
const layOut = ({ buttonTop = (offline) => (offline ? 92 : 60), scrolled = () => 0 }: Layout = {}) => {
  const offline = () => document.querySelector('[role="status"]')?.textContent?.startsWith('Offline') ?? false
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [top, bottom] = this.tagName === 'BUTTON' ? [buttonTop(offline()), buttonTop(offline()) + 26] : [0, 100]
    return { top, bottom } as DOMRect
  })
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() => scrolled(offline()))
  const scroll = vi.fn()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll })
  onTestFinished(() => {
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
  })
  return scroll
}

const focusSyncNow = async (status: GoogleStatus, over: Partial<GoogleApi> = {}) => {
  const setup = mount(status, over)
  await advance(0)
  syncing().focus()
  return setup
}

test.each([
  [
    'a look finds doji offline',
    async () => {
      const { box } = await focusSyncNow(SIGNED_IN)
      box.status = OFFLINE
      await advance(1_000)
    },
  ],
  [
    'Sync now ends offline',
    async () => {
      await focusSyncNow(SIGNED_IN, { syncNow: async () => OFFLINE })
      await act(async () => syncing().click())
    },
  ],
  [
    'Sync now fails and the line goes back to what it said',
    async () => {
      await focusSyncNow(OFFLINE, { syncNow: () => Promise.reject(new Error('network')) })
      await act(async () => syncing().click())
    },
  ],
  [
    'a slow answer ends offline',
    async (scroll: ReturnType<typeof layOut>) => {
      let answer: () => void = () => undefined
      const choose = vi.fn(() => new Promise<GoogleStatus>((done) => (answer = () => done(OFFLINE))))
      const { box } = mount(CHOOSE, { choose })
      await advance(0)
      button("Keep this computer's").focus()
      await act(async () => button("Keep this computer's").click())
      box.status = { ...SIGNED_IN, sync: 'syncing' }
      await advance(1_000)
      // The question was brought into view as it showed up, which is another matter.
      scroll.mockClear()
      await act(async () => answer())
    },
  ],
])('Should bring the button under the keyboard back into the menu when %s', async (_name, happens) => {
  vi.useFakeTimers()
  const scroll = layOut()
  await happens(scroll)
  expect(screen.getByRole('status').textContent).toBe('Offline')
  expect(scroll.mock.calls).toEqual([[{ block: 'nearest' }]])
  expect(scroll.mock.contexts[0]).toBe(syncing())
  expect(document.activeElement).toBe(syncing())
})

test('Should bring the button under the keyboard back when it goes past the top of the menu', async () => {
  vi.useFakeTimers()
  const scroll = layOut({ buttonTop: (offline) => (offline ? 10 : -10) })
  const { box } = await focusSyncNow(OFFLINE)
  box.status = SIGNED_IN
  await advance(1_000)
  expect(scroll.mock.contexts).toEqual([syncing()])
})

// As Chrome does when a line above turns shorter and then longer than before: the menu's scroll moves by itself.
test('Should bring the button back into the menu though the browser moved the scroll of the menu with the change', async () => {
  vi.useFakeTimers()
  const scroll = layOut({ scrolled: (offline) => (offline ? 18 : 0) })
  const { box } = await focusSyncNow(SIGNED_IN)
  box.status = OFFLINE
  await advance(1_000)
  expect(scroll.mock.contexts).toEqual([syncing()])
})

test.each([
  ['the button was out of sight already', { buttonTop: (offline: boolean) => (offline ? 120 : 92) }],
  ['only a scroll of the menu has taken the button out of sight', { scrolled: (offline: boolean) => (offline ? 8 : 40) }],
  ['the button has moved and still shows whole', { buttonTop: (offline: boolean) => (offline ? 70 : 60) }],
])('Should leave the menu where it is when %s', async (_name, layout) => {
  vi.useFakeTimers()
  const scroll = layOut(layout)
  const { box } = await focusSyncNow(SIGNED_IN)
  box.status = OFFLINE
  await advance(1_000)
  expect(screen.getByRole('status').textContent).toBe('Offline')
  expect(scroll).not.toHaveBeenCalled()
})

test('Should leave the menu where it is when the keyboard is elsewhere', async () => {
  vi.useFakeTimers()
  const scroll = layOut()
  const { api, box } = fakeApi(SIGNED_IN)
  renderWithTheme(
    <>
      <button type="button">Elsewhere</button>
      <GooglePanel api={api} />
    </>,
  )
  await advance(0)
  button('Elsewhere').focus()
  box.status = OFFLINE
  await advance(1_000)
  expect(screen.getByRole('status').textContent).toBe('Offline')
  expect(scroll).not.toHaveBeenCalled()
})

test('Should leave the keyboard where it was moved to while a sync that fails was under way', async () => {
  vi.useFakeTimers()
  let fail: () => void = () => undefined
  const { api } = fakeApi(SIGNED_IN, { syncNow: () => new Promise<GoogleStatus>((_done, reject) => (fail = () => reject(new Error('network')))) })
  renderWithTheme(
    <>
      <input aria-label="Elsewhere" />
      <GooglePanel api={api} />
    </>,
  )
  await advance(0)
  syncing().focus()
  await act(async () => syncing().click())
  // A look made while the keyboard was still in the panel.
  await advance(1_000)
  screen.getByRole('textbox').focus()
  await act(async () => fail())
  expect(screen.getByRole('alert')).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('textbox'))
})

const NEWS = { rev: 5, how: 'copy' as const, refused: false, at: '2026-11-27T14:32:00' }

const mountAs = (status: GoogleStatus, props: Partial<ComponentProps<typeof GooglePanel>>, over: Partial<GoogleApi> = {}) => {
  const setup = fakeApi(status, over)
  const element = (more: Partial<ComponentProps<typeof GooglePanel>>) => (
    <ThemeProvider theme={themes.midnight}>
      <GooglePanel api={setup.api} {...more} />
    </ThemeProvider>
  )
  const view = render(element(props))
  return { ...setup, ...view, again: (more: Partial<ComponentProps<typeof GooglePanel>>) => view.rerender(element(more)) }
}

test('Should tell in the menu what Drive did, until OK, and leave the keyboard on Sync now', async () => {
  const onSeen = vi.fn()
  const onNewsShown = vi.fn()
  const view = mountAs(SIGNED_IN, { place: 'account', news: NEWS, onSeen, onNewsShown })
  const told = await screen.findByText(/^Your settings were replaced by the copy in Google Drive at /)
  expect(told.textContent).toMatch(/ Your previous copy is kept as a backup\.$/)
  expect(told.getAttribute('role')).toBe('status')
  expect(screen.getByText('Settings replaced')).toBeTruthy()
  expect(onNewsShown.mock.calls).toEqual([[5]])
  await pressByKeyboard('OK')
  expect(onSeen).toHaveBeenCalledTimes(1)
  expect(document.activeElement).toBe(button('Sync now'))
  view.again({ place: 'account', news: null, onSeen, onNewsShown })
  expect(screen.queryByText(/^Your settings were replaced/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'OK' })).toBeNull()
})

test.each([
  [{ ...NEWS, refused: true }, /^Your settings were replaced by the copy in Google Drive at .*\. Your last change could not be saved\.$/, 'Settings replaced'],
  [{ ...NEWS, how: 'merge' as const }, /^Your settings were merged with the changes in Google Drive at .*\. Your previous copy is kept as a backup\.$/, 'Settings merged'],
])('Should say what was lost or kept, and how Drive changed the settings (%#)', async (news, sentence, line) => {
  mountAs(SIGNED_IN, { news })
  expect(await screen.findByText(sentence)).toBeTruthy()
  expect(screen.getByText(line)).toBeTruthy()
})

test.each([
  ['nothing is signed in', SIGNED_OUT],
  ['the sign-in is unfinished', WAITING],
])('Should tell of no news while %s', async (_name, status) => {
  const onNewsShown = vi.fn()
  mountAs(status, { news: NEWS, onNewsShown })
  await screen.findByText('Google Drive')
  expect(screen.queryByRole('button', { name: 'OK' })).toBeNull()
  expect(onNewsShown).not.toHaveBeenCalled()
})

test.each([
  ['the account menu while signed out', 'account', SIGNED_OUT, false, 'Hide from the bar'],
  ['Settings while signed in', 'settings', SIGNED_IN, false, 'Hide from the bar'],
  ['Settings while the sign-in expired', 'settings', { ...SIGNED_IN, sync: 'expired' as const }, false, 'Hide from the bar'],
  ['Settings while signed out with the control hidden', 'settings', SIGNED_OUT, true, 'Show in the bar'],
  ['Settings while signed in with the control hidden', 'settings', SIGNED_IN, true, 'Show in the bar'],
  ['the account menu while signed in', 'account', SIGNED_IN, false, null],
  ['Settings while signed out', 'settings', SIGNED_OUT, false, null],
] as const)('Should offer to hide or show the control in %s', async (_name, place, status, hidden, name) => {
  const onHide = vi.fn()
  const onShow = vi.fn()
  mountAs(status, { place, hidden, onHide, onShow })
  await screen.findByText('Google Drive')
  expect(screen.queryAllByRole('button', { name: /in the bar|from the bar/ }).map((found) => found.textContent)).toEqual(name ? [name] : [])
  if (!name) return
  await userEvent.setup().click(button(name))
  expect([onHide.mock.calls.length, onShow.mock.calls.length]).toEqual(hidden ? [0, 1] : [1, 0])
})

test('Should offer to hide the control only on a wide screen, and to show it again on any', async () => {
  const view = mountAs(SIGNED_IN, { place: 'settings', hidden: false, onHide: vi.fn(), onShow: vi.fn() })
  const hide = await screen.findByRole('button', { name: 'Hide from the bar' })
  expect(declared(hide, 'display', '(max-width: 600px)')).toBe('none')
  view.again({ place: 'settings', hidden: true, onHide: vi.fn(), onShow: vi.fn() })
  expect(declared(button('Show in the bar'), 'display', '(max-width: 600px)')).toBeUndefined()
})

test('Should keep the keyboard on the toggle of the control, or on Sign in once the toggle goes', async () => {
  const props = (hidden: boolean) => ({ place: 'settings' as const, hidden, onHide: vi.fn(), onShow: vi.fn() })
  const view = mountAs(SIGNED_IN, props(false))
  const toggle = await screen.findByRole('button', { name: 'Hide from the bar' })
  await pressByKeyboard('Hide from the bar')
  view.again(props(true))
  expect(document.activeElement).toBe(toggle)
  expect(toggle.textContent).toBe('Show in the bar')
  view.unmount()
  mountAs(SIGNED_OUT, props(true))
  await pressByKeyboard('Show in the bar')
  expect(document.activeElement).toBe(button('Sign in with Google'))
})

test('Should put signing in again before signing out once the sign-in expired', async () => {
  mount({ ...SIGNED_IN, sync: 'expired' })
  expect(await screen.findByText('Signed out by Google')).toBeTruthy()
  expect(screen.getAllByRole('button').map((found) => found.textContent)).toEqual(['Sign in with Google', 'Sign out of this computer'])
})

test('Should separate signing out in the menu of the account', async () => {
  mountAs(SIGNED_IN, { place: 'account' })
  const out = await screen.findByRole('button', { name: 'Sign out of this computer' })
  expect(out.previousElementSibling?.getAttribute('role')).toBe('separator')
})

test('Should tell the app of a sync asked for here, which its own looks would learn of late', async () => {
  const told = vi.fn()
  mountAs(SIGNED_IN, { told }, { syncNow: vi.fn(() => new Promise<GoogleStatus>(() => undefined)) })
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Sync now' }))
  expect(told).toHaveBeenLastCalledWith({ ...SIGNED_IN, sync: 'syncing' })
})

test.each([
  ['the diamond, which turned reaches past its box', { ...SIGNED_IN, sync: 'failed' as const }, '5.5px'],
  ['any other mark', SIGNED_IN, '4px'],
])('Should keep the words of the status clear of %s', async (_name, status, gap) => {
  mount(status)
  const mark = (await screen.findByRole('status')).querySelector('[data-mark]') as HTMLElement
  expect(declared(mark, 'margin-right')).toBe(gap)
})

const REVOKE = 'Revoke access…'
const REVOKE_TEXT =
  "Remove doji's access to your Google Drive? Every computer you use doji on stops syncing and has to sign in again. Your file stays in your Drive."

test('Should offer to sign out of this computer and, apart, to revoke access', async () => {
  const signedIn = mount(SIGNED_IN)
  expect(await screen.findByRole('button', { name: REVOKE })).toBeTruthy()
  expect(button('Sign out of this computer')).toBeTruthy()
  signedIn.unmount()
  for (const status of [CHOOSE, EXPIRED]) {
    const view = mount(status)
    expect(await screen.findByRole('button', { name: 'Sign out of this computer' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: REVOKE })).toBeNull()
    view.unmount()
  }
})

test('Should ask before revoking access and revoke only once confirmed', async () => {
  const { api } = mount(SIGNED_IN)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: REVOKE }))
  const dialog = screen.getByRole('dialog', { name: 'Revoke access?' })
  expect(dialog.textContent).toContain(REVOKE_TEXT)
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
  expect(api.revokeAccess).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.revokeAccess).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(button(REVOKE))

  await user.click(button(REVOKE))
  await user.click(screen.getByRole('button', { name: 'Revoke access' }))
  expect(api.revokeAccess).toHaveBeenCalledTimes(1)
  expect(api.signOut).not.toHaveBeenCalled()
  expect(await signInButton()).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(button('Sign in with Google'))
})

test('Should close the revoke window with Escape and nothing else', async () => {
  const { api } = mount(SIGNED_IN)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: REVOKE }))
  const outside = vi.fn()
  window.addEventListener('keydown', outside)
  onTestFinished(() => window.removeEventListener('keydown', outside))
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(outside).not.toHaveBeenCalled()
  expect(api.revokeAccess).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(button(REVOKE))
})

test('Should keep the keyboard inside the revoke window', async () => {
  mount(SIGNED_IN)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: REVOKE }))
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Revoke access' }))
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }))
  await user.tab({ shift: true })
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Revoke access' }))
})

test('Should not let access be revoked while offline', async () => {
  mount(OFFLINE)
  const user = userEvent.setup()
  const revoke = await screen.findByRole('button', { name: REVOKE })
  expect(revoke.getAttribute('aria-disabled')).toBe('true')
  expect((revoke as HTMLButtonElement).disabled).toBe(false)
  await user.click(revoke)
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('Should say that access is still there when revoking fails', async () => {
  const revokeAccess = vi.fn(async (): Promise<GoogleStatus> => {
    throw new Error('network')
  })
  mount(SIGNED_IN, { revokeAccess })
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: REVOKE }))
  await user.click(screen.getByRole('button', { name: 'Revoke access' }))
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Could not reach Google, so doji still has access to your Google Drive. Try again.',
  )
  expect(screen.getByText('ana@example.com')).toBeTruthy()
  expect(document.activeElement).toBe(button(REVOKE))
})

test.each([
  ['a question comes up', CHOOSE],
  ['the sign-in expires', EXPIRED],
  ['someone signs out elsewhere', SIGNED_OUT],
])('Should close the revoke window when %s, and keep the keyboard out from behind it', async (_name, next) => {
  vi.useFakeTimers()
  const { box } = mount(SIGNED_IN)
  await advance(0)
  await act(async () => button('Revoke access…').click())
  expect(screen.getByRole('dialog', { name: 'Revoke access?' })).toBeTruthy()
  box.status = next
  await advance(1_000)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Revoke access' })).toBeNull()
})

test('Should not say that access is still there when revoking fails for another reason than Google not answering', async () => {
  const revokeAccess = vi.fn(async (): Promise<GoogleStatus> => {
    throw Object.assign(new Error('internal'), { code: 'internal' })
  })
  mount(SIGNED_IN, { revokeAccess })
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: REVOKE }))
  await user.click(screen.getByRole('button', { name: 'Revoke access' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Could not reach Google Drive. Try again.')
})

test('Should bring into view the warning of a revoke that failed for another reason', async () => {
  const scroll = vi.fn()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll })
  onTestFinished(() => {
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
  })
  const revokeAccess = vi.fn(async (): Promise<GoogleStatus> => {
    throw Object.assign(new Error('internal'), { code: 'internal' })
  })
  mount(SIGNED_IN, { revokeAccess })
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: REVOKE }))
  await user.click(screen.getByRole('button', { name: 'Revoke access' }))
  const alert = await screen.findByRole('alert')
  expect(scroll.mock.contexts).toContain(alert)
})

test.each(['offline', 'unavailable', 'network'])('Should say that access is still there when Google could not be told, with a %s failure', async (code) => {
  const revokeAccess = vi.fn(async (): Promise<GoogleStatus> => {
    throw Object.assign(new Error(code), { code })
  })
  mount(SIGNED_IN, { revokeAccess })
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: REVOKE }))
  await user.click(screen.getByRole('button', { name: 'Revoke access' }))
  expect((await screen.findByRole('alert')).textContent).toContain('doji still has access')
})

test('Should make the revoke action smaller than the others', async () => {
  mount(SIGNED_IN)
  await screen.findByRole('button', { name: REVOKE })
  expect(getComputedStyle(button(REVOKE)).fontSize).toBe('12px')
})

test('Should stop waiting and look again when the app hears of the return from Google', async () => {
  vi.useFakeTimers()
  const hears = new Set<() => void>()
  const desktop: DesktopApi = {
    startAtLogin: { get: async () => false, set: async () => false },
    menuTexts: async () => undefined,
    onGoogleReturn: (hear) => {
      hears.add(hear)
      return () => hears.delete(hear)
    },
  }
  const leave = vi.fn()
  const { api, box } = fakeApi(SIGNED_OUT)
  renderWithTheme(
    <DojiProvider value={{ ...createHttpClient(), desktop }}>
      <GooglePanel api={api} leave={leave} />
    </DojiProvider>,
  )
  await advance(0)
  await act(async () => button('Sign in with Google').click())
  expect(leave).toHaveBeenCalledTimes(1)
  expect(hears.size).toBe(1)
  box.status = SIGNED_IN
  await advance(1_000)
  await act(async () => hears.forEach((hear) => hear()))
  expect(screen.getByText('ana@example.com')).toBeTruthy()
  expect(screen.queryByText(UNFINISHED)).toBeNull()
  expect(hears.size).toBe(0)
})

test('Should offer to sign in in Spanish', async () => {
  const { api } = fakeApi(SIGNED_OUT)
  renderWithTheme(<GooglePanel api={api} />, { language: 'es' })
  expect(await screen.findByRole('button', { name: 'Entrar con Google' })).toBeTruthy()
  expect(screen.getByText(/^Guarda tus ajustes en tu propio Google Drive/)).toBeTruthy()
})

test('Should compare the copies in Spanish', async () => {
  const { api } = fakeApi(CHOOSE)
  renderWithTheme(<GooglePanel api={api} />, { language: 'es' })
  expect(await screen.findByText('Has entrado como ana@example.com.')).toBeTruthy()
  expect(screen.getByText('Este ordenador: 3 listas, 41 símbolos, 12 dibujos · 27 nov 2026, 14:05')).toBeTruthy()
  expect(screen.getByText('Google Drive: 1 lista, 1 símbolo, 1 dibujo')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Conservar los de este ordenador' })).toBeTruthy()
})
