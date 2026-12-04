import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { StateProblem } from '../../../shared/types'
import { renderWithTheme } from '../../test/render'
import { UnreadableState } from './index'

const PARTS: StateProblem = { id: 'p', kind: 'parts', parts: ['lines', 'theme'] }

const mount = (problem: StateProblem = PARTS, over: { busy?: boolean; failed?: boolean } = {}) => {
  const onRepair = vi.fn()
  renderWithTheme(<UnreadableState problem={problem} busy={over.busy ?? false} failed={over.failed ?? false} onRepair={onRepair} />)
  return { onRepair, user: userEvent.setup() }
}

const KEPT = 'The file is kept first as a copy, state.json.bak-….'
const RESTORED = `${KEPT} doji then uses the copy in Google Drive, or the default settings.`
const WAITS = 'Correct the file and doji opens by itself. Until then, nothing is saved or synced.'
// With nothing to read, a readable copy in Google Drive takes the place of the file without being asked.
const MAY_RESTORE =
  'Correct the file and doji opens by itself. Until then, nothing is saved or uploaded; if Google Drive has a readable copy, doji restores it and keeps a copy of this file first.'

test.each<[StateProblem, string, string, string, string]>([
  [{ id: 'p', kind: 'json', parts: [] }, 'state.json is not valid JSON.', MAY_RESTORE, 'Start over', RESTORED],
  [{ id: 'p', kind: 'lists', parts: [] }, 'There is no watchlist doji can read in state.json.', MAY_RESTORE, 'Start over', RESTORED],
  [PARTS, 'doji cannot read all of these parts of state.json: lines, theme.', WAITS, 'Open without what it cannot read', KEPT],
])('Should say what is wrong, what doji does meanwhile and what the button does (%#)', (problem, reason, meanwhile, button, under) => {
  mount(problem)
  expect(screen.getByRole('alert').textContent).toBe('doji cannot read its settings, so it has changed nothing.')
  expect(screen.getByText(reason)).toBeTruthy()
  expect(screen.getAllByText(/^Correct the file/).map((line) => line.textContent)).toEqual([meanwhile])
  expect(screen.getByRole('button', { name: button })).toBeTruthy()
  expect(screen.getByText(under)).toBeTruthy()
})

test('Should go on only when the person asks', async () => {
  const { onRepair, user } = mount()
  expect(onRepair).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button'))
  expect(onRepair).toHaveBeenCalledTimes(1)
})

test('Should keep the keyboard on the button, which does nothing, while it works', async () => {
  const { onRepair, user } = mount(PARTS, { busy: true })
  const button = screen.getByRole('button') as HTMLButtonElement
  expect([button.getAttribute('aria-disabled'), button.disabled]).toEqual(['true', false])
  await user.click(button)
  expect(onRepair).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(button)
})

test('Should say when the button did not work', () => {
  mount(PARTS, { failed: true })
  expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toContain('That did not work, and nothing was changed. Try again.')
})

test('Should show a failure as one, and the busy button as such', () => {
  mount(PARTS, { busy: true, failed: true })
  const failure = screen.getByText('That did not work, and nothing was changed. Try again.')
  const reason = screen.getByText('doji cannot read all of these parts of state.json: lines, theme.')
  expect(getComputedStyle(failure).color).not.toBe(getComputedStyle(reason).color)
  expect(getComputedStyle(screen.getByRole('button')).opacity).toBe('0.5')
})

test('Should say in Spanish what it cannot read and what the button does', () => {
  renderWithTheme(<UnreadableState problem={PARTS} busy={false} failed onRepair={vi.fn()} />, { language: 'es' })
  expect(screen.getByText('doji no puede leer sus ajustes, así que no ha cambiado nada.')).toBeTruthy()
  expect(screen.getByText('doji no puede leer todas estas partes de state.json: lines, theme.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Abrir sin lo que no puede leer' })).toBeTruthy()
  expect(screen.getByText('No ha funcionado y no se ha cambiado nada. Inténtalo de nuevo.')).toBeTruthy()
})
