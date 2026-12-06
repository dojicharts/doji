import { NOTE_MAX_LENGTH } from '../../../shared/limits'
import { displaySymbol } from '../../../shared/symbols'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type NotesPanelProps = {
  symbol: string
  text: string
  onChange: (text: string) => void
}

export const NotesPanel = ({ symbol, text, onChange }: NotesPanelProps) => {
  const t = useT()

  return (
    <Styles.Text
      aria-label={t('notes.toggle', { symbol: displaySymbol(symbol) })}
      placeholder={t('notes.placeholder')}
      maxLength={NOTE_MAX_LENGTH}
      value={text}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}
