import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { ThemeProvider } from 'styled-components'
import type { Language } from '../../shared/i18n/languages'
import { LanguageProvider } from '../i18n/LanguageContext'
import { themes } from '../theme/tokens'

export const renderWithTheme = (ui: ReactElement, { language = 'en' }: { language?: Language } = {}) =>
  render(
    <ThemeProvider theme={themes.midnight}>
      <LanguageProvider language={language}>{ui}</LanguageProvider>
    </ThemeProvider>,
  )
