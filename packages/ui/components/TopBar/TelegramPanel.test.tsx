import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { TelegramApi, TelegramStatus } from '../../api/client'
import { renderWithTheme } from '../../test/render'
import { declared } from '../../test/styleRules'
import { TelegramPanel } from './TelegramPanel'

const OFF: TelegramStatus = { connected: false, bot: null, linked: false }
const CONNECTED: TelegramStatus = { connected: true, bot: 'doji_alerts_bot', linked: false }
const LINKED: TelegramStatus = { ...CONNECTED, linked: true }

const failure = (code: string) => Object.assign(new Error(code), { code })

const fakeApi = (start: TelegramStatus, over: Partial<TelegramApi> = {}): TelegramApi => ({
  status: vi.fn(async () => start),
  connect: vi.fn(async () => CONNECTED),
  link: vi.fn(async () => LINKED),
  test: vi.fn(async () => ({ ok: true })),
  disconnect: vi.fn(async () => OFF),
  ...over,
})

test('Should connect a bot from the token pasted', async () => {
  const api = fakeApi(OFF)
  renderWithTheme(<TelegramPanel api={api} />)
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Bot token'), '123:abc')
  await user.click(screen.getByRole('button', { name: 'Connect' }))
  expect(api.connect).toHaveBeenCalledWith('123:abc')
  expect(await screen.findByText(/@doji_alerts_bot connected/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Link chat' })).toBeTruthy()
})

test('Should say when Telegram does not take the token', async () => {
  const api = fakeApi(OFF, { connect: vi.fn(async () => Promise.reject(failure('invalid_token'))) })
  renderWithTheme(<TelegramPanel api={api} />)
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Bot token'), 'nope')
  await user.click(screen.getByRole('button', { name: 'Connect' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Telegram did not accept that token.')
})

test('Should link the chat once the user wrote to the bot, and say when nobody has yet', async () => {
  const link = vi.fn().mockRejectedValueOnce(failure('no_message')).mockResolvedValueOnce(LINKED)
  const api = fakeApi(CONNECTED, { link })
  renderWithTheme(<TelegramPanel api={api} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Link chat' }))
  expect((await screen.findByRole('alert')).textContent).toBe('The bot has not received any message yet. Send it one and try again.')
  await user.click(screen.getByRole('button', { name: 'Link chat' }))
  expect(await screen.findByText('Alerts go to @doji_alerts_bot.')).toBeTruthy()
})

test('Should send a test message and disconnect the bot', async () => {
  const api = fakeApi(LINKED)
  renderWithTheme(<TelegramPanel api={api} />)
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Send test message' }))
  expect((await screen.findByRole('status')).textContent).toBe('Test message sent.')
  await user.click(screen.getByRole('button', { name: 'Disconnect' }))
  await waitFor(() => expect(screen.getByLabelText('Bot token')).toBeTruthy())
  expect(api.disconnect).toHaveBeenCalled()
})

test.each([
  ['Not connected', OFF],
  ['Chat not linked', CONNECTED],
  ['Connected', LINKED],
] as const)('Should say %s in its row', async (state, start) => {
  renderWithTheme(<TelegramPanel api={fakeApi(start)} />)
  const row = await screen.findByRole('group', { name: 'Telegram alerts' })
  expect(within(row).getByText(state)).toBeTruthy()
})

test('Should keep the long offer behind its info button until it is pressed', async () => {
  renderWithTheme(<TelegramPanel api={fakeApi(OFF)} />)
  const info = await screen.findByRole('button', { name: 'About Telegram alerts' })
  const offer = screen.getByText(/^Get your price alerts on your phone/)
  expect(offer.hasAttribute('hidden')).toBe(true)
  expect(info.getAttribute('aria-expanded')).toBe('false')
  await userEvent.setup().click(info)
  expect(info.getAttribute('aria-expanded')).toBe('true')
  expect(offer.hasAttribute('hidden')).toBe(false)
})

test('Should keep the step to follow in sight once a bot is connected', async () => {
  renderWithTheme(<TelegramPanel api={fakeApi(CONNECTED)} />)
  const step = await screen.findByText(/@doji_alerts_bot connected/)
  expect(step.closest('[hidden]')).toBeNull()
})

const focusOn = async (label: string, role: 'button' | 'textbox' = 'button') => {
  const element = role === 'button' ? await screen.findByRole('button', { name: label }) : await screen.findByLabelText(label)
  element.focus()
  return element
}

test.each([
  ['connecting a bot', OFF, 'Bot token', 'Link chat'],
  ['linking the chat', CONNECTED, 'Link chat', 'Send test message'],
  ['disconnecting before the chat is linked', CONNECTED, 'Disconnect', 'Bot token'],
  ['disconnecting', LINKED, 'Disconnect', 'Bot token'],
] as const)('Should keep the keyboard in the panel after %s', async (_name, start, pressed, home) => {
  renderWithTheme(<TelegramPanel api={fakeApi(start)} />)
  const user = userEvent.setup()
  if (pressed === 'Bot token') {
    const input = await focusOn(pressed, 'textbox')
    await user.keyboard('123:abc{Enter}')
    await waitFor(() => expect(input.isConnected).toBe(false))
  } else {
    const element = await focusOn(pressed)
    await user.keyboard('{Enter}')
    await waitFor(() => expect(element.isConnected).toBe(false))
  }
  const expected = home === 'Bot token' ? await screen.findByLabelText(home) : await screen.findByRole('button', { name: home })
  expect(document.activeElement).toBe(expected)
})

test.each([
  ['Send test message', LINKED, 'test'],
  ['Link chat', CONNECTED, 'link'],
  ['Connect', OFF, 'connect'],
] as const)('Should keep the keyboard on %s while it is under way, and if it fails', async (name, start, method) => {
  let fail: (error: Error) => void = () => undefined
  const pending = vi.fn(() => new Promise<never>((_resolve, reject) => (fail = reject)))
  const api = fakeApi(start, { [method]: pending })
  renderWithTheme(<TelegramPanel api={api} />)
  const user = userEvent.setup()
  if (method === 'connect') {
    await user.type(await screen.findByLabelText('Bot token'), '123:abc')
  }
  const button = await focusOn(name)
  await user.keyboard('{Enter}')
  await waitFor(() => expect(pending).toHaveBeenCalledTimes(1))
  expect(button.hasAttribute('disabled')).toBe(false)
  expect(button.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(button)
  await user.keyboard('{Enter}')
  expect(pending).toHaveBeenCalledTimes(1)
  fail(failure('network'))
  expect((await screen.findByRole('alert')).textContent).toBe('Could not reach Telegram. Try again later.')
  expect(button.getAttribute('aria-disabled')).toBe('false')
  expect(document.activeElement).toBe(button)
})

test('Should leave the keyboard where it was moved to while an action was under way', async () => {
  let finish: (status: TelegramStatus) => void = () => undefined
  const disconnect = vi.fn(() => new Promise<TelegramStatus>((resolve) => (finish = resolve)))
  renderWithTheme(
    <>
      <TelegramPanel api={fakeApi(LINKED, { disconnect })} />
      <input aria-label="Elsewhere" />
    </>,
  )
  const user = userEvent.setup()
  await focusOn('Disconnect')
  await user.keyboard('{Enter}')
  await waitFor(() => expect(disconnect).toHaveBeenCalled())
  const elsewhere = screen.getByLabelText('Elsewhere')
  elsewhere.focus()
  finish(OFF)
  await screen.findByLabelText('Bot token')
  expect(document.activeElement).toBe(elsewhere)
})

test('Should offer Connect and Link chat as the primary button and Send test as the secondary one', async () => {
  const { unmount } = renderWithTheme(<TelegramPanel api={fakeApi(OFF)} />)
  const connect = await screen.findByRole('button', { name: 'Connect' })
  expect(declared(connect, 'background')).toBe('rgb(41, 98, 255)')
  unmount()
  const linking = renderWithTheme(<TelegramPanel api={fakeApi(CONNECTED)} />)
  expect(declared(await screen.findByRole('button', { name: 'Link chat' }), 'background')).toBe('rgb(41, 98, 255)')
  linking.unmount()
  renderWithTheme(<TelegramPanel api={fakeApi(LINKED)} />)
  const test = await screen.findByRole('button', { name: 'Send test message' })
  expect(declared(test, 'background-color')).toBe('transparent')
  expect(declared(test, 'border')).toBe('1px solid rgb(42, 46, 57)')
})
