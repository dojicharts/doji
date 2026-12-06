import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { Holding } from '../../../shared/types'
import { renderWithTheme } from '../../test/render'
import { PositionPanel } from '.'

const setup = (holding?: Holding, price: number | null = 55) => {
  const onChange = vi.fn()
  renderWithTheme(<PositionPanel symbol="KO" holding={holding} price={price} currency="USD" onChange={onChange} />)
  return { onChange, user: userEvent.setup() }
}

test('Should say the shares, the average price and the gain on top when there is a position', () => {
  setup({ quantity: 100, price: 50 })
  expect(screen.getByText('100 @ 50.00')).toBeTruthy()
  expect(screen.getByText('+10.00% +$500')).toBeTruthy()
})

test('Should say nothing on top without a position', () => {
  setup()
  expect(screen.queryByText(/@/)).toBeNull()
})

test('Should not say a gain while the price is not known', () => {
  setup({ quantity: 100, price: 50 }, null)
  expect(screen.getByText('100 @ 50.00')).toBeTruthy()
  expect(screen.queryByText(/%/)).toBeNull()
})

test('Should show the form straight away', () => {
  setup()
  expect(screen.getByRole('spinbutton', { name: 'Shares' })).toBeTruthy()
  expect(screen.getByRole('spinbutton', { name: 'Average price' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Remove position' })).toBeNull()
})

test('Should save the shares and the average price once both are valid', async () => {
  const { onChange, user } = setup()
  await user.type(screen.getByRole('spinbutton', { name: 'Shares' }), '100')
  await user.type(screen.getByRole('spinbutton', { name: 'Average price' }), '58.2{Enter}')
  expect(onChange).toHaveBeenLastCalledWith({ quantity: 100, price: 58.2 })
})

test('Should not save a position without shares or price', async () => {
  const { onChange, user } = setup()
  await user.type(screen.getByRole('spinbutton', { name: 'Shares' }), '0')
  await user.type(screen.getByRole('spinbutton', { name: 'Average price' }), '58.2{Enter}')
  expect(onChange).not.toHaveBeenCalled()
})

test('Should save a change to a position with Enter', async () => {
  const { onChange, user } = setup({ quantity: 100, price: 50 })
  const shares = screen.getByRole('spinbutton', { name: 'Shares' })
  await user.clear(shares)
  await user.type(shares, '150{Enter}')
  expect(onChange).toHaveBeenLastCalledWith({ quantity: 150, price: 50 })
})

test('Should remove the position', async () => {
  const { onChange, user } = setup({ quantity: 100, price: 50 })
  expect((screen.getByRole('spinbutton', { name: 'Shares' }) as HTMLInputElement).value).toBe('100')
  await user.click(screen.getByRole('button', { name: 'Remove position' }))
  expect(onChange).toHaveBeenLastCalledWith(null)
})

test('Should write the position in Spanish', () => {
  renderWithTheme(<PositionPanel symbol="KO" holding={{ quantity: 2, price: 50 }} price={55} currency="USD" onChange={vi.fn()} />, { language: 'es' })
  expect(screen.getByRole('spinbutton', { name: 'Acciones' })).toBeTruthy()
  expect(screen.getByRole('spinbutton', { name: 'Precio medio' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Quitar la posición' })).toBeTruthy()
})
