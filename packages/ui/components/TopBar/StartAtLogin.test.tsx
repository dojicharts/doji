import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThemeProvider } from 'styled-components'
import { expect, test, vi } from 'vitest'
import type { DesktopApi } from '../../api/client'
import { DojiProvider } from '../../api/DojiContext'
import { createHttpClient } from '../../api/httpClient'
import { themes } from '../../theme/tokens'
import { StartAtLogin } from './StartAtLogin'

const LABEL = 'Open doji when the computer starts'

const show = (desktop?: DesktopApi) =>
  render(
    <ThemeProvider theme={themes.midnight}>
      <DojiProvider value={{ ...createHttpClient(), ...(desktop ? { desktop } : {}) }}>
        <StartAtLogin />
      </DojiProvider>
    </ThemeProvider>,
  )

const app = (initial: boolean, set: (on: boolean) => Promise<boolean> = async (on) => on) => {
  const get = vi.fn(async () => initial)
  const change = vi.fn(set)
  return { desktop: { startAtLogin: { get, set: change }, menuTexts: async () => undefined } satisfies DesktopApi, get, change }
}

test('Should show nothing outside the app', () => {
  const view = show()
  expect(view.container.textContent).toBe('')
})

test('Should show the state the app has, and wait for it before it can be changed', async () => {
  const { desktop, get } = app(true)
  show(desktop)
  const box = screen.getByRole('checkbox', { name: LABEL }) as HTMLInputElement
  expect(box.disabled).toBe(true)
  await waitFor(() => expect(box.disabled).toBe(false))
  expect(box.checked).toBe(true)
  expect(get).toHaveBeenCalledTimes(1)
})

test('Should tell the app what is chosen and show the state it answers', async () => {
  const { desktop, change } = app(false)
  show(desktop)
  const box = (await screen.findByRole('checkbox', { name: LABEL })) as HTMLInputElement
  await waitFor(() => expect(box.disabled).toBe(false))
  await userEvent.click(box)
  expect(change).toHaveBeenCalledWith(true)
  await waitFor(() => expect(box.checked).toBe(true))
  await userEvent.click(box)
  expect(change).toHaveBeenLastCalledWith(false)
  await waitFor(() => expect(box.checked).toBe(false))
})

test('Should show what the app says even when it says otherwise than asked', async () => {
  const { desktop } = app(false, async () => false)
  show(desktop)
  const box = (await screen.findByRole('checkbox', { name: LABEL })) as HTMLInputElement
  await waitFor(() => expect(box.disabled).toBe(false))
  await userEvent.click(box)
  await waitFor(() => expect(box.checked).toBe(false))
})

test('Should put back the old state and say so when the app cannot change it', async () => {
  let refused = true
  const { desktop } = app(false, async (on) => {
    if (refused) throw new Error('no autostart')
    return on
  })
  show(desktop)
  const box = (await screen.findByRole('checkbox', { name: LABEL })) as HTMLInputElement
  await waitFor(() => expect(box.disabled).toBe(false))
  await userEvent.click(box)
  expect((await screen.findByRole('alert')).textContent).toBe('Could not change that. Try again.')
  expect(box.checked).toBe(false)
  refused = false
  await userEvent.click(box)
  await waitFor(() => expect(box.checked).toBe(true))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('Should say so and let it be changed when the app cannot tell the state', async () => {
  const change = vi.fn(async (on: boolean) => on)
  const desktop = {
    startAtLogin: {
      get: vi.fn(async (): Promise<boolean> => {
        throw new Error('no autostart')
      }),
      set: change,
    },
    menuTexts: async () => undefined,
  } satisfies DesktopApi
  show(desktop)
  expect((await screen.findByRole('alert')).textContent).toBe('Could not read that. Try again.')
  const box = screen.getByRole('checkbox', { name: LABEL }) as HTMLInputElement
  expect(box.disabled).toBe(false)
  expect(box.checked).toBe(false)
  await userEvent.click(box)
  expect(change).toHaveBeenCalledWith(true)
  await waitFor(() => expect(box.checked).toBe(true))
  expect(screen.queryByRole('alert')).toBeNull()
})
