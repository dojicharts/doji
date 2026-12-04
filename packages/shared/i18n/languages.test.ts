import { expect, test } from 'vitest'
import { isLanguageChoice, languagesOfHeader, localeOf, pickLanguage, resolveLanguage } from './languages'

test.each([
  [['es-ES'], 'es'],
  [['es-419'], 'es'],
  [['es'], 'es'],
  [['ES_mx'], 'es'],
  [['ca-ES', 'es'], 'es'],
  [['en-GB', 'es'], 'en'],
  [['pt-BR'], 'en'],
  [['pt-BR', 'fr'], 'en'],
  [[], 'en'],
  [[''], 'en'],
] as const)('Should pick the first language doji speaks from %j: %s', (preferred, expected) => {
  expect(pickLanguage(preferred)).toBe(expected)
})

test('Should keep the choice of a language and follow the system on system', () => {
  expect(resolveLanguage('en', ['es-ES'])).toBe('en')
  expect(resolveLanguage('es', ['en-US'])).toBe('es')
  expect(resolveLanguage('system', ['es-ES'])).toBe('es')
  expect(resolveLanguage('system', ['fr-FR'])).toBe('en')
})

test('Should read Accept-Language in order of quality', () => {
  expect(languagesOfHeader('fr;q=0.4, es-ES;q=0.9, en;q=0.8')).toEqual(['es-ES', 'en', 'fr'])
  expect(languagesOfHeader('en-US,en;q=0.9,es;q=0.8')).toEqual(['en-US', 'en', 'es'])
})

test('Should keep the order of languages of the same quality', () => {
  expect(languagesOfHeader('es, en')).toEqual(['es', 'en'])
  expect(languagesOfHeader('fr;q=0.5, de;q=0.5')).toEqual(['fr', 'de'])
})

test('Should skip the wildcard, what is refused and what is not a quality', () => {
  expect(languagesOfHeader('*')).toEqual([])
  expect(languagesOfHeader('es;q=0, en')).toEqual(['en'])
  expect(languagesOfHeader('es;q=x, en;q=0.5')).toEqual(['es', 'en'])
})

test('Should read no header as no languages', () => {
  expect(languagesOfHeader(undefined)).toEqual([])
  expect(languagesOfHeader(null)).toEqual([])
  expect(languagesOfHeader('')).toEqual([])
})

test('Should give each language its own locale', () => {
  expect(localeOf('en')).toBe('en-US')
  expect(localeOf('es')).toBe('es-ES')
})

test('Should know the choices a person can make', () => {
  expect(['system', 'en', 'es'].every(isLanguageChoice)).toBe(true)
  expect([undefined, null, 'fr', 'EN', 0].some(isLanguageChoice)).toBe(false)
})
