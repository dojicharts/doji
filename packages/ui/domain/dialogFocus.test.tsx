import { fireEvent, render, screen } from '@testing-library/react'
import type { KeyboardEvent } from 'react'
import { expect, test } from 'vitest'
import { keepTabInside } from './dialogFocus'

const Dialog = () => (
  <div
    role="dialog"
    aria-label="Box"
    tabIndex={-1}
    onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => keepTabInside(event, event.currentTarget)}
  >
    <button type="button" role="tab" tabIndex={-1}>
      Other tab
    </button>
    <button type="button" role="tab" tabIndex={0}>
      Open tab
    </button>
    <input type="radio" name="one" aria-label="Unchecked" defaultChecked={false} />
    <input type="radio" name="one" aria-label="Checked" defaultChecked />
    <input type="file" aria-label="Hidden file" tabIndex={-1} />
    <button type="button" disabled>
      Disabled
    </button>
    <button type="button">Last</button>
  </div>
)

const press = (element: HTMLElement, shiftKey = false) => fireEvent.keyDown(element, { key: 'Tab', shiftKey })

test('Should send Tab from the last stop back to the first, skipping what is out of the Tab order', () => {
  render(<Dialog />)
  const last = screen.getByRole('button', { name: 'Last' })
  last.focus()
  press(last)
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Open tab' }))
})

test('Should send Shift+Tab from the first stop to the last', () => {
  render(<Dialog />)
  const first = screen.getByRole('tab', { name: 'Open tab' })
  first.focus()
  press(first, true)
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Last' }))
})

test('Should send Shift+Tab from the dialog itself to the last stop', () => {
  render(<Dialog />)
  const dialog = screen.getByRole('dialog')
  dialog.focus()
  press(dialog, true)
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Last' }))
})

test('Should not take a tab with tabindex -1, an unchecked radio or a hidden input as the end of the dialog', () => {
  render(<Dialog />)
  const checked = screen.getByRole('radio', { name: 'Checked' })
  checked.focus()
  expect(press(checked)).toBe(true)
  const other = screen.getByRole('tab', { name: 'Other tab' })
  other.focus()
  expect(press(other, true)).toBe(true)
})

test('Should leave other keys alone', () => {
  render(<Dialog />)
  const last = screen.getByRole('button', { name: 'Last' })
  last.focus()
  fireEvent.keyDown(last, { key: 'a' })
  expect(document.activeElement).toBe(last)
})
