import { fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { ScaleMode } from '../../shared/types'
import { renderWithTheme } from '../test/render'
import { declared } from '../test/styleRules'
import { RangeBar } from './RangeBar'

const setup = () => {
  const handlers = { onRange: vi.fn(), onGoTo: vi.fn() }
  renderWithTheme(<RangeBar {...handlers} />)
  return { handlers, user: userEvent.setup() }
}

test('Should show each span of time up to today', async () => {
  const { handlers, user } = setup()
  await user.click(screen.getByRole('button', { name: 'Show 1 year' }))
  expect(handlers.onRange).toHaveBeenLastCalledWith('1Y')
  await user.click(screen.getByRole('button', { name: 'Show year to date' }))
  expect(handlers.onRange).toHaveBeenLastCalledWith('YTD')
  await user.click(screen.getByRole('button', { name: 'Show all' }))
  expect(handlers.onRange).toHaveBeenLastCalledWith('All')
})

test('Should go to the date written', async () => {
  const { handlers, user } = setup()
  const field = screen.getByLabelText('Go to date')
  fireEvent.change(field, { target: { value: '2024-03-15' } })
  await user.type(field, '{Enter}')
  expect(handlers.onGoTo).toHaveBeenCalledWith('2024-03-15')
})

test('Should name the spans in Spanish', async () => {
  const handlers = { onRange: vi.fn(), onGoTo: vi.fn() }
  renderWithTheme(<RangeBar {...handlers} />, { language: 'es' })
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['1M', '3M', '6M', 'YTD', '1A', '5A', 'Todo'])
  await userEvent.setup().click(screen.getByRole('button', { name: 'Mostrar 1 año' }))
  expect(handlers.onRange).toHaveBeenCalledWith('1Y')
  expect(screen.getByLabelText('Ir a la fecha')).toBeTruthy()
})

const withScale = (scale: ScaleMode) => {
  const handlers = { onRange: vi.fn(), onGoTo: vi.fn(), onScale: vi.fn() }
  renderWithTheme(<RangeBar {...handlers} scale={scale} />)
  return { handlers, user: userEvent.setup() }
}

test('Should turn the percent and the logarithmic scale on and off at the price axis', async () => {
  const off = withScale('normal')
  const percent = screen.getByRole('button', { name: 'Percent scale' })
  const log = screen.getByRole('button', { name: 'Logarithmic scale' })
  expect([percent.textContent, log.textContent]).toEqual(['%', 'log'])
  expect([percent.getAttribute('aria-pressed'), log.getAttribute('aria-pressed')]).toEqual(['false', 'false'])
  await off.user.click(percent)
  expect(off.handlers.onScale).toHaveBeenLastCalledWith('percent')
  await off.user.click(log)
  expect(off.handlers.onScale).toHaveBeenLastCalledWith('log')
})

test('Should show which scale is on and turn it back to normal with a second click', async () => {
  const { handlers, user } = withScale('percent')
  expect(screen.getByRole('button', { name: 'Percent scale' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('button', { name: 'Logarithmic scale' }).getAttribute('aria-pressed')).toBe('false')
  await user.click(screen.getByRole('button', { name: 'Percent scale' }))
  expect(handlers.onScale).toHaveBeenLastCalledWith('normal')
  await user.click(screen.getByRole('button', { name: 'Logarithmic scale' }))
  expect(handlers.onScale).toHaveBeenLastCalledWith('log')
})

test('Should offer no scale toggles without somewhere to report them', () => {
  setup()
  expect(screen.queryByRole('button', { name: 'Percent scale' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Logarithmic scale' })).toBeNull()
})

test('Should name the scale toggles in Spanish', () => {
  renderWithTheme(<RangeBar onRange={vi.fn()} onGoTo={vi.fn()} scale="log" onScale={vi.fn()} />, { language: 'es' })
  expect(screen.getByRole('button', { name: 'Escala en porcentaje' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Escala logarítmica' }).getAttribute('aria-pressed')).toBe('true')
})

test('Should keep the scale toggles whole and let the spans and the date give way in a narrow pane', () => {
  withScale('normal')
  const spans = screen.getByRole('button', { name: 'Show 1 year' }).parentElement as HTMLElement
  const toggles = screen.getByRole('button', { name: 'Percent scale' }).parentElement as HTMLElement
  expect([declared(spans, 'overflow'), declared(spans, 'min-width'), declared(spans, 'flex-wrap'), declared(spans, 'height')]).toEqual(['hidden', '0px', 'wrap', '22px'])
  expect(declared(toggles, 'flex')).toBe('0 0 auto')
  expect(declared(toggles, 'margin-left')).toBe('auto')
  expect(declared(screen.getByRole('button', { name: 'Show 1 year' }), 'flex')).toBe('0 0 auto')
})

test('Should tell a pressed toggle by its background and not by its colour alone', () => {
  withScale('log')
  const log = screen.getByRole('button', { name: 'Logarithmic scale' })
  expect(declared(log, 'background')).toBe('rgb(20, 46, 97)')
  expect(declared(screen.getByRole('button', { name: 'Percent scale' }), 'background')).not.toBe('rgb(20, 46, 97)')
})
