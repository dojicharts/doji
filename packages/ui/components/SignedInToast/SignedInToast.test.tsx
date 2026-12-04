import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { renderWithTheme } from '../../test/render'
import { declared } from '../../test/styleRules'
import { NoticeToast, SignedInToast } from '.'

test('Should announce who signed in and what doji will do', () => {
  renderWithTheme(<SignedInToast email="ana@example.com" onDismiss={vi.fn()} />)
  expect(screen.getByRole('status').textContent).toBe('Signed in as ana@example.com. doji will keep your settings in your Drive.OK')
})

test('Should go away on OK, by keyboard too', async () => {
  const onDismiss = vi.fn()
  renderWithTheme(<SignedInToast email="ana@example.com" onDismiss={onDismiss} />)
  const user = userEvent.setup()
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'OK' }))
  await user.keyboard('{Enter}')
  expect(onDismiss).toHaveBeenCalledTimes(1)
})

test('Should stay until it is dismissed', () => {
  vi.useFakeTimers()
  const onDismiss = vi.fn()
  renderWithTheme(<SignedInToast email="ana@example.com" onDismiss={onDismiss} />)
  vi.advanceTimersByTime(60 * 60_000)
  expect(onDismiss).not.toHaveBeenCalled()
  vi.useRealTimers()
})

test('Should keep clear of the edge of the chart, and take the whole width of a narrow screen', () => {
  renderWithTheme(<SignedInToast email="ana@example.com" onDismiss={vi.fn()} />)
  const notice = screen.getByRole('status')
  expect(declared(notice, 'margin-right')).toBe('12px')
  expect(declared(notice, 'max-width')).toBe('480px')
  expect(declared(notice, 'align-self', '(max-width: 600px)')).toBe('stretch')
  expect(declared(notice, 'max-width', '(max-width: 600px)')).toBe('none')
  expect(declared(notice, 'margin-right', '(max-width: 600px)')).toBe('0px')
})

test('Should say any other thing the same way', () => {
  renderWithTheme(<NoticeToast text="Your settings were replaced." onDismiss={vi.fn()} />)
  expect(screen.getByRole('status').textContent).toBe('Your settings were replaced.OK')
})

test('Should announce who signed in in Spanish', () => {
  renderWithTheme(<SignedInToast email="ana@example.com" onDismiss={vi.fn()} />, { language: 'es' })
  expect(screen.getByRole('status').textContent).toBe('Has entrado como ana@example.com. doji guardará tus ajustes en tu Drive.OK')
})
