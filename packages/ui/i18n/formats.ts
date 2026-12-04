import { type Language, localeOf } from '../../shared/i18n/languages'

export const systemLanguages = (): readonly string[] => {
  if (typeof navigator === 'undefined') return []
  if (navigator.languages?.length) return navigator.languages
  return navigator.language ? [navigator.language] : []
}

const formats = new Map<string, Intl.DateTimeFormat>()

export const dateFormat = (language: Language, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => {
  const id = `${language}${JSON.stringify(options)}`
  const known = formats.get(id)
  if (known) return known
  const format = new Intl.DateTimeFormat(localeOf(language), options)
  formats.set(id, format)
  return format
}
