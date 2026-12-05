import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { moveInMenu } from './menuKeys'

const Panel = () => (
  <div role="dialog" aria-label="Panel" onKeyDown={(event) => moveInMenu(event, event.currentTarget)}>
    <button type="button">First</button>
    <input type="password" aria-label="Key" />
    <input type="number" aria-label="Number" />
    <input type="color" aria-label="Colour" />
    <button type="button">Last</button>
  </div>
)

const press = (element: HTMLElement, key: string) => fireEvent.keyDown(element, { key })

test('Should leave a text field with the up and down arrows but keep its Home and End', () => {
  render(<Panel />)
  const key = screen.getByLabelText('Key')
  key.focus()
  press(key, 'Home')
  expect(document.activeElement).toBe(key)
  press(key, 'ArrowDown')
  expect(document.activeElement).toBe(screen.getByLabelText('Number'))
  press(screen.getByLabelText('Key'), 'ArrowUp')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }))
})

test('Should keep every key of a number field', () => {
  render(<Panel />)
  const number = screen.getByLabelText('Number')
  number.focus()
  for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) {
    press(number, key)
    expect(document.activeElement).toBe(number)
  }
})

test('Should walk through a colour picker, which has no arrows of its own', () => {
  render(<Panel />)
  const colour = screen.getByLabelText('Colour')
  colour.focus()
  press(colour, 'ArrowDown')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Last' }))
})

test('Should ignore a key pressed with a modifier', () => {
  render(<Panel />)
  const first = screen.getByRole('button', { name: 'First' })
  first.focus()
  fireEvent.keyDown(first, { key: 'ArrowDown', shiftKey: true })
  expect(document.activeElement).toBe(first)
})
