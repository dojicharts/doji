export const LANGUAGES = ['en', 'es'] as const

export type Language = (typeof LANGUAGES)[number]

export type LanguageChoice = 'system' | Language

export const DEFAULT_LANGUAGE: Language = 'en'

export const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', es: 'Español' }

const LOCALES: Record<Language, string> = { en: 'en-US', es: 'es-ES' }

export const localeOf = (language: Language): string => LOCALES[language]

const supported = (tag: string): Language | null => {
  const primary = tag.trim().toLowerCase().split(/[-_]/)[0]
  return LANGUAGES.find((language) => language === primary) ?? null
}

export const pickLanguage = (preferred: readonly string[]): Language => {
  for (const tag of preferred) {
    const language = supported(tag)
    if (language) return language
  }
  return DEFAULT_LANGUAGE
}

export const resolveLanguage = (choice: LanguageChoice, preferred: readonly string[]): Language =>
  choice === 'system' ? pickLanguage(preferred) : choice

export const languagesOfHeader = (header: string | null | undefined): string[] => {
  if (!header) return []
  const entries = header.split(',').flatMap((part, order) => {
    const [tag, ...params] = part.trim().split(';')
    if (!tag || tag === '*') return []
    const weight = params.map((param) => /^\s*q\s*=\s*([\d.]+)\s*$/i.exec(param)).find((found) => found)
    const quality = weight ? Number(weight[1]) : 1
    return Number.isFinite(quality) && quality > 0 ? [{ tag: tag.trim(), quality, order }] : []
  })
  return entries.sort((a, b) => b.quality - a.quality || a.order - b.order).map((entry) => entry.tag)
}

export const isLanguageChoice = (value: unknown): value is LanguageChoice =>
  value === 'system' || LANGUAGES.some((language) => language === value)
