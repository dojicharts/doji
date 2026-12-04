import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { DesktopApi } from '../../api/client'
import { DojiProvider } from '../../api/DojiContext'
import { createHttpClient } from '../../api/httpClient'
import type { Language } from '../../../shared/i18n/languages'
import { renderWithTheme } from '../../test/render'
import { AiPanel } from './AiPanel'

const APP = '/Applications/doji.app/Contents/MacOS/doji'

type Setup = Awaited<ReturnType<NonNullable<DesktopApi['aiSetup']>>>

const MAC: Setup = { command: APP, args: ['--mcp'], system: 'macos', temporary: false }

const show = (aiSetup?: () => Promise<Setup>, language: Language = 'en') => {
  const desktop: DesktopApi | undefined = aiSetup
    ? { startAtLogin: { get: async () => false, set: async (on) => on }, menuTexts: async () => undefined, aiSetup }
    : undefined
  return renderWithTheme(
    <DojiProvider value={{ ...createHttpClient(), ...(desktop ? { desktop } : {}) }}>
      <AiPanel />
    </DojiProvider>,
    { language },
  )
}

afterEach(() => vi.restoreAllMocks())

test('Should show nothing in the browser', () => {
  const view = show()
  expect(view.container.textContent).toBe('')
})

test('Should show the command for Claude Code with the path of the app', async () => {
  show(async () => MAC)
  expect(await screen.findByText(`claude mcp add --scope user doji -- '${APP}' --mcp`)).toBeTruthy()
  expect(screen.getByText('Connect your AI')).toBeTruthy()
  expect((screen.getByRole('radio', { name: 'Claude Code' }) as HTMLInputElement).checked).toBe(true)
})

test('Should change the text when another AI app is chosen', async () => {
  show(async () => MAC)
  await screen.findByText(/claude mcp add/)
  await userEvent.setup().click(screen.getByRole('radio', { name: 'Claude Desktop' }))
  expect(screen.getByText(/"mcpServers"/).textContent).toContain(APP)
  expect(screen.getByText(/Add this to claude_desktop_config.json/)).toBeTruthy()
  expect(screen.queryByText(/claude mcp add/)).toBeNull()
})

test('Should copy the text and say so', async () => {
  const user = userEvent.setup()
  const writeText = vi.spyOn(navigator.clipboard, 'writeText')
  show(async () => MAC)
  await screen.findByText(/claude mcp add/)
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  expect(await screen.findByRole('status')).toHaveProperty('textContent', 'Copied.')
  expect(writeText).toHaveBeenCalledWith(`claude mcp add --scope user doji -- '${APP}' --mcp`)
})

test('Should say when it cannot copy', async () => {
  const user = userEvent.setup()
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
  show(async () => MAC)
  await screen.findByText(/claude mcp add/)
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Could not copy. Select the text and copy it.')
})

test('Should only ask to move a copy that macOS runs isolated, without offering its path', async () => {
  show(async () => ({ ...MAC, temporary: true }))
  expect((await screen.findByRole('alert')).textContent).toContain('Move doji to Applications')
  expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull()
  expect(screen.queryByRole('radio')).toBeNull()
  expect(screen.queryByText(new RegExp(APP))).toBeNull()
})

test('Should say when it cannot read how to connect', async () => {
  show(async () => {
    throw new Error('no path')
  })
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Could not read how to connect. Try again.'))
  expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull()
})

test('Should say it in Spanish', async () => {
  show(async () => MAC, 'es')
  expect(await screen.findByText('Conectar tu IA')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Copiar' })).toBeTruthy()
  expect(screen.getByText('Otras aplicaciones')).toBeTruthy()
})
