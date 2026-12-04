import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import type { LanguageChoice } from '../../../shared/i18n/languages'
import { renderWithTheme } from '../../test/render'
import { LanguagePanel } from './LanguagePanel'

afterEach(() => vi.restoreAllMocks())

const setup = (choice: LanguageChoice, language: 'en' | 'es' = 'en') => {
  const onChoose = vi.fn()
  renderWithTheme(<LanguagePanel choice={choice} onChoose={onChoose} />, { language })
  return { onChoose, user: userEvent.setup() }
}

const radio = (name: string): HTMLInputElement => screen.getByRole('radio', { name }) as HTMLInputElement

test('Should mark the language that is saved', () => {
  setup('es')
  expect(radio('Español').checked).toBe(true)
  expect(radio('English').checked).toBe(false)
  expect(radio('System (English)').checked).toBe(false)
})

test('Should mark the system language by default', () => {
  setup('system')
  expect(radio('System (English)').checked).toBe(true)
})

test('Should tell what each choice is for', async () => {
  const { onChoose, user } = setup('system')
  await user.click(radio('Español'))
  expect(onChoose).toHaveBeenLastCalledWith('es')
  await user.click(radio('English'))
  expect(onChoose).toHaveBeenLastCalledWith('en')
})

test('Should name the language the system gives', () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['es-MX', 'en'])
  setup('system')
  expect(radio('System (Español)')).toBeTruthy()
})

test('Should tell which language each name is in, for a screen reader', () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['es-ES'])
  setup('system')
  expect(screen.getByText('English').getAttribute('lang')).toBe('en')
  expect(screen.getAllByText('Español').map((name) => name.getAttribute('lang'))).toEqual(['es', 'es'])
})

test('Should write the section and the system choice in Spanish, and each language by its own name', () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US'])
  setup('system', 'es')
  expect(screen.getByText('Idioma')).toBeTruthy()
  expect(radio('Del sistema (English)').checked).toBe(true)
  expect(radio('English')).toBeTruthy()
  expect(radio('Español')).toBeTruthy()
})
