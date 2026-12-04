import { expect, test } from 'vitest'
import en from './en.json'
import es from './es.json'
import { translator } from './translate'

const holesOf = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((hole) => hole[1]).sort()

test('Should have the same keys in English and in Spanish', () => {
  expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort())
})

test('Should have no empty text', () => {
  const empty = [...Object.entries(en), ...Object.entries(es)].filter(([, text]) => text.trim() === '').map(([key]) => key)
  expect(empty).toEqual([])
})

test('Should keep the same holes in every text of both languages', () => {
  const different = Object.keys(en).filter((key) => {
    const [english, spanish] = [(en as Record<string, string>)[key], (es as Record<string, string>)[key]]
    return holesOf(english).join() !== holesOf(spanish).join()
  })
  expect(different).toEqual([])
})

test('Should give every plural its one and its other form', () => {
  const keys = Object.keys(en)
  const bases = new Set(keys.filter((key) => /\.(one|other)$/.test(key)).map((key) => key.replace(/\.(one|other)$/, '')))
  const lacking = [...bases].filter((base) => !keys.includes(`${base}.one`) || !keys.includes(`${base}.other`))
  expect(lacking).toEqual([])
})

test('Should fill the holes of a text', () => {
  expect(translator('en')('settings.language.system', { language: 'Español' })).toBe('System (Español)')
  expect(translator('es')('settings.language.system', { language: 'English' })).toBe('Del sistema (English)')
})

test('Should leave a hole it is given nothing for as it is', () => {
  expect(translator('en')('settings.language.system')).toBe('System ({language})')
  expect(translator('en')('settings.language.system', { other: 1 })).toBe('System ({language})')
})

test('Should answer in the language it was made for', () => {
  expect(translator('en').language).toBe('en')
  expect(translator('es').language).toBe('es')
  expect(translator('es')('native.menu.quit')).toBe('Salir de doji')
})

test('Should give the same translator for the same language', () => {
  expect(translator('es')).toBe(translator('es'))
  expect(translator('en')).not.toBe(translator('es'))
})

const pluralBases = Object.keys(en)
  .filter((key) => key.endsWith('.other'))
  .map((key) => key.replace(/\.other$/, ''))

test.each([
  ['en', en],
  ['es', es],
] as const)('Should use the form of the count of each plural in %s', (language, messages) => {
  const plural = translator(language).plural
  const text = (key: string): string => (messages as Record<string, string>)[key]
  const bases = pluralBases as Parameters<typeof plural>[0][]
  expect(bases.length).toBeGreaterThan(0)
  for (const base of bases) {
    expect(plural(base, 1, { price: 'P', name: 'N', days: 'D', date: 'T' })).toBe(
      text(`${base}.one`).replace('{count}', '1').replace('{price}', 'P').replace('{name}', 'N').replace('{days}', 'D').replace('{date}', 'T'),
    )
    expect(plural(base, 0)).toBe(text(`${base}.other`).replace('{count}', '0'))
    expect(plural(base, 2)).toBe(text(`${base}.other`).replace('{count}', '2'))
  }
})

test('Should make a word agree with the count in Spanish', () => {
  const t = translator('es')
  expect(t.plural('topBar.alertsArmed', 1)).toBe('Alertas, 1 activa')
  expect(t.plural('topBar.alertsArmed', 2)).toBe('Alertas, 2 activas')
})
