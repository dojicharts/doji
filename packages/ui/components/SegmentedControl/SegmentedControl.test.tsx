import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { renderWithTheme } from '../../test/render'
import { SegmentedControl, type SegmentedOption } from '.'

type Scale = 'normal' | 'log' | 'percent'

const OPTIONS: SegmentedOption<Scale>[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'log', label: 'Logarithmic', face: 'Log' },
  { value: 'percent', label: 'Percent', face: '%' },
]

const Stateful = ({ onChange }: { onChange?: (value: Scale) => void }) => {
  const [value, setValue] = useState<Scale>('normal')
  return (
    <SegmentedControl
      label="Price scale"
      value={value}
      options={OPTIONS}
      onChange={(next) => {
        setValue(next)
        onChange?.(next)
      }}
    />
  )
}

test('Should name the group and each option, and mark the current one', () => {
  renderWithTheme(<SegmentedControl label="Price scale" value="log" options={OPTIONS} onChange={vi.fn()} />)
  const group = screen.getByRole('radiogroup', { name: 'Price scale' })
  const radios = screen.getAllByRole('radio') as HTMLInputElement[]
  expect(group.contains(radios[0])).toBe(true)
  expect(radios.map((radio) => [radio.getAttribute('aria-label'), radio.checked])).toEqual([
    ['Normal', false],
    ['Logarithmic', true],
    ['Percent', false],
  ])
  expect(new Set(radios.map((radio) => radio.name)).size).toBe(1)
})

test('Should report the option clicked', async () => {
  const onChange = vi.fn()
  renderWithTheme(<SegmentedControl label="Price scale" value="normal" options={OPTIONS} onChange={onChange} />)
  await userEvent.setup().click(screen.getByRole('radio', { name: 'Percent' }))
  expect(onChange).toHaveBeenCalledWith('percent')
})

test('Should move the choice with the arrow keys', async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  renderWithTheme(<Stateful onChange={onChange} />)
  screen.getByRole('radio', { name: 'Normal' }).focus()
  await user.keyboard('{ArrowRight}')
  expect(onChange).toHaveBeenLastCalledWith('log')
  expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Logarithmic' }))
  await user.keyboard('{ArrowRight}{ArrowRight}')
  expect(onChange).toHaveBeenLastCalledWith('normal')
  await user.keyboard('{ArrowLeft}')
  expect(onChange).toHaveBeenLastCalledWith('percent')
  expect((screen.getByRole('radio', { name: 'Percent' }) as HTMLInputElement).checked).toBe(true)
})

test('Should show a short face or an icon but keep the full name for screen readers and the tooltip', () => {
  renderWithTheme(
    <SegmentedControl
      label="Cursor"
      value="a"
      options={[
        { value: 'a', label: 'Free', face: <svg data-testid="icon" /> },
        { value: 'b', label: 'Magnet to close', face: 'M' },
      ]}
      onChange={vi.fn()}
    />,
  )
  expect(screen.getByTestId('icon')).toBeTruthy()
  expect(screen.getByText('M').getAttribute('aria-hidden')).toBe('true')
  expect(screen.getByRole('radio', { name: 'Magnet to close' }).closest('label')?.getAttribute('title')).toBe('Magnet to close')
  expect(screen.getByRole('radio', { name: 'Free' }).closest('label')?.getAttribute('title')).toBe('Free')
})

test('Should show the full name when an option has no face of its own', () => {
  renderWithTheme(<SegmentedControl label="Currency" value="a" options={[{ value: 'a', label: 'Euros' }]} onChange={vi.fn()} />)
  expect(screen.getByText('Euros').getAttribute('aria-hidden')).toBe('true')
})
