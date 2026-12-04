import { LANGUAGE_NAMES, type Language, type LanguageChoice, pickLanguage } from '../../../shared/i18n/languages'
import { systemLanguages } from '../../i18n/formats'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type LanguagePanelProps = { choice: LanguageChoice; onChoose: (choice: LanguageChoice) => void }

const CHOICES: LanguageChoice[] = ['system', 'en', 'es']

const MARK = '\u0001'

const named = (language: Language) => <span lang={language}>{LANGUAGE_NAMES[language]}</span>

export const LanguagePanel = ({ choice, onChoose }: LanguagePanelProps) => {
  const t = useT()
  const system = pickLanguage(systemLanguages())
  const [before, after] = t('settings.language.system', { language: MARK }).split(MARK)
  return (
    <>
      <Styles.MenuSection>{t('settings.language')}</Styles.MenuSection>
      {CHOICES.map((option) => (
        <Styles.MenuRow key={option}>
          <input type="radio" name="language" checked={choice === option} onChange={() => onChoose(option)} />
          <Styles.RowLabel>
            {option === 'system' ? (
              <>
                {before}
                {named(system)}
                {after}
              </>
            ) : (
              named(option)
            )}
          </Styles.RowLabel>
        </Styles.MenuRow>
      ))}
    </>
  )
}
