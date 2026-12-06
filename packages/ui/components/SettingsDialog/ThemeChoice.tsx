import { useId } from 'react'
import type { ThemeName } from '../../../shared/types'
import { useT } from '../../i18n/LanguageContext'
import { THEME_OPTIONS, themes } from '../../theme/tokens'
import * as TopBar from '../TopBar/styles'
import * as Styles from './styles'

type ThemeChoiceProps = { theme: ThemeName; onTheme: (theme: ThemeName) => void }

export const ThemeChoice = ({ theme, onTheme }: ThemeChoiceProps) => {
  const t = useT()
  const titleId = useId()
  return (
    <>
      <TopBar.MenuSection id={titleId}>{t('topBar.theme')}</TopBar.MenuSection>
      <Styles.ThemeGrid role="radiogroup" aria-labelledby={titleId}>
        {THEME_OPTIONS.map((option) => (
          <TopBar.MenuRow key={option.name}>
            <input type="radio" name="settings-theme" checked={theme === option.name} onChange={() => onTheme(option.name)} />
            <TopBar.ThemeSwatch
              aria-hidden="true"
              $chart={themes[option.name].chart.bg}
              $up={themes[option.name].chart.up}
              $down={themes[option.name].chart.down}
              $accent={themes[option.name].ui.accent}
            />
            <TopBar.RowLabel>{t(option.label)}</TopBar.RowLabel>
          </TopBar.MenuRow>
        ))}
      </Styles.ThemeGrid>
    </>
  )
}
