import { createContext, type ReactNode, useContext } from 'react'
import type { Language } from '../../shared/i18n/languages'
import { type Translate, translator } from '../../shared/i18n/translate'

const LanguageContext = createContext<Language>('en')

export const LanguageProvider = ({ language, children }: { language: Language; children: ReactNode }) => (
  <LanguageContext.Provider value={language}>{children}</LanguageContext.Provider>
)

export const useLanguage = (): Language => useContext(LanguageContext)

export const useT = (): Translate => translator(useLanguage())
