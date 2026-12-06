import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { renderWithTheme } from '../../test/render'
import { NotesPanel } from '.'

const setup = (text = '') => {
  const onChange = vi.fn()
  renderWithTheme(<NotesPanel symbol="KO" text={text} onChange={onChange} />)
  return { onChange, user: userEvent.setup() }
}

test('Should show the note of the symbol and say which symbol it is for', () => {
  setup('Comprar por debajo de 60')
  expect((screen.getByRole('textbox', { name: 'Notes for KO' }) as HTMLTextAreaElement).value).toBe('Comprar por debajo de 60')
})

test('Should report what is written', async () => {
  const { onChange, user } = setup('Tesi')
  await user.type(screen.getByRole('textbox', { name: 'Notes for KO' }), 's')
  expect(onChange).toHaveBeenLastCalledWith('Tesis')
})

test('Should write the notes in Spanish', () => {
  renderWithTheme(<NotesPanel symbol="KO" text="x" onChange={vi.fn()} />, { language: 'es' })
  expect(screen.getByRole('textbox', { name: 'Notas de KO' })).toBeTruthy()
  expect(screen.getByPlaceholderText('Tesis, precio de entrada, plan…')).toBeTruthy()
})
