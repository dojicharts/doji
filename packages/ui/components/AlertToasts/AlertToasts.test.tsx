import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { renderWithTheme } from '../../test/render'
import { declared } from '../../test/styleRules'
import { SignedInToast } from '../SignedInToast'
import { AlertToasts } from '.'

const fired = [
  { id: 'KO:a:1', text: 'KO crossed 100.00 going up', time: '15:32' },
  { id: 'PEP:b:2', text: 'PEP crossed 140.00 going down', time: '15:40' },
]

test('Should list every fired alert with the time it fired', () => {
  renderWithTheme(<AlertToasts fired={fired} onDismiss={vi.fn()} />)
  const items = screen.getAllByRole('status').map((item) => item.textContent)
  expect(items[0]).toContain('KO crossed 100.00 going up')
  expect(items[0]).toContain('15:32')
  expect(items[1]).toContain('PEP crossed 140.00 going down')
})

test('Should show nothing when no alert has fired', () => {
  renderWithTheme(<AlertToasts fired={[]} onDismiss={vi.fn()} />)
  expect(screen.queryByRole('status')).toBeNull()
})

test('Should dismiss the alert whose close button is pressed', async () => {
  const onDismiss = vi.fn()
  renderWithTheme(<AlertToasts fired={fired} onDismiss={onDismiss} />)
  await userEvent.setup().click(screen.getByRole('button', { name: 'Dismiss PEP crossed 140.00 going down' }))
  expect(onDismiss).toHaveBeenCalledWith('PEP:b:2')
})

const NARROW = '(max-width: 600px)'

const withNotice = () => {
  renderWithTheme(
    <AlertToasts fired={fired} onDismiss={vi.fn()}>
      <SignedInToast email="ana@example.com" onDismiss={vi.fn()} />
    </AlertToasts>,
  )
  const [first, second, notice] = screen.getAllByRole('status')
  return { first, second, notice, stack: notice.parentElement as HTMLElement }
}

test('Should stack what it is given after the alerts', () => {
  const { first, second, notice, stack } = withNotice()
  const alerts = first.parentElement as HTMLElement
  expect(second.parentElement).toBe(alerts)
  expect([...stack.children]).toEqual([alerts, notice])
})

test('Should leave each alert the width it has without the notice', () => {
  const { first, stack } = withNotice()
  // The alerts stretch among themselves, as they did, and the stack stretches nothing to the width of the notice.
  expect(declared(stack, 'align-items')).toBe('flex-start')
  expect(declared(first.parentElement as HTMLElement, 'flex-direction')).toBe('column')
  expect(declared(first.parentElement as HTMLElement, 'align-items')).toBeUndefined()
})

test('Should move the whole stack to the bottom of a narrow screen for a notice, so that neither covers the other', () => {
  const { notice, stack } = withNotice()
  expect(declared(stack, 'position', NARROW)).toBe('fixed')
  // A notice that left the stack by itself would lie over the alerts.
  expect(declared(notice, 'position', NARROW)).toBeUndefined()
  expect(declared(notice, 'position')).toBeUndefined()
})

test('Should take the pointer only where a toast is drawn, while the stack is wider than its alerts for a notice', () => {
  const { first, notice, stack } = withNotice()
  expect(declared(stack, 'pointer-events')).toBe('none')
  expect(declared(first.parentElement as HTMLElement, 'pointer-events')).toBeUndefined()
  expect(declared(first, 'pointer-events')).toBe('auto')
  expect(declared(notice, 'pointer-events')).toBe('auto')
})

test('Should keep the alerts in the chart on a narrow screen while there is no notice', () => {
  renderWithTheme(
    <AlertToasts fired={fired} onDismiss={vi.fn()}>
      {false}
    </AlertToasts>,
  )
  const stack = screen.getAllByRole('status')[0].parentElement?.parentElement as HTMLElement
  expect(declared(stack, 'position')).toBe('absolute')
  expect(declared(stack, 'position', NARROW)).toBeUndefined()
  expect(declared(stack, 'pointer-events')).toBeUndefined()
})

test('Should write the button that dismisses an alert in Spanish', () => {
  renderWithTheme(<AlertToasts fired={[{ id: 'a', text: 'KO crossed 100.00 going up', time: '15:32' }]} onDismiss={vi.fn()} />, { language: 'es' })
  expect(screen.getByRole('button', { name: 'Descartar KO crossed 100.00 going up' })).toBeTruthy()
})
