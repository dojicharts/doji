import { fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { PALETTE } from '../../../shared/limits'
import { renderWithTheme } from '../../test/render'
import { ColorPalette } from '.'

const setup = (value: string) => {
  const onPick = vi.fn()
  renderWithTheme(<ColorPalette value={value} onPick={onPick} nameOf={(color) => `Color ${color}`} otherLabel="Other color" />)
  return { onPick, user: userEvent.setup() }
}

test('Should offer the sixteen colours of the palette and a free choice', () => {
  setup('#FF9800')
  expect(PALETTE).toHaveLength(16)
  expect(PALETTE).toContain('#FFFFFF')
  expect(screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(PALETTE.map((color) => `Color ${color}`))
  expect(screen.getByLabelText('Other color').getAttribute('type')).toBe('color')
})

test('Should mark the current colour whatever its case', () => {
  setup('#2962ff')
  expect(screen.getByRole('button', { name: 'Color #2962FF' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('button', { name: 'Color #FF9800' }).getAttribute('aria-pressed')).toBe('false')
})

test('Should mark white when the colour is written short', () => {
  setup('#fff')
  expect(screen.getByRole('button', { name: 'Color #FFFFFF' }).getAttribute('aria-pressed')).toBe('true')
  expect((screen.getByLabelText('Other color') as HTMLInputElement).value).toBe('#ffffff')
})

test('Should report a swatch and a free colour in capitals', async () => {
  const { onPick, user } = setup('#FF9800')
  await user.click(screen.getByRole('button', { name: 'Color #089981' }))
  expect(onPick).toHaveBeenLastCalledWith('#089981')
  fireEvent.change(screen.getByLabelText('Other color'), { target: { value: '#12ab9f' } })
  expect(onPick).toHaveBeenLastCalledWith('#12AB9F')
})

test('Should not ring the free choice while the colour is in the palette', () => {
  setup('#FF9800')
  const free = screen.getByLabelText('Other color')
  expect(getComputedStyle(free).boxShadow).not.toContain('rgb(41, 98, 255)')
  expect((free as HTMLInputElement).value).toBe('#ff9800')
})

test('Should mark the free choice when the colour is not in the palette', () => {
  setup('#123456')
  expect(getComputedStyle(screen.getByLabelText('Other color')).boxShadow).toContain('rgb(41, 98, 255)')
  expect(screen.getAllByRole('button').every((button) => button.getAttribute('aria-pressed') === 'false')).toBe(true)
})
