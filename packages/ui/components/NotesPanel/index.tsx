import { useState } from 'react'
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
  const [open, setOpen] = useState(false)
  const shown = displaySymbol(symbol)
  const label = t('notes.toggle', { symbol: shown })

  return (
    <Styles.Panel>
      <Styles.Toggle type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((current) => !current)}>
        <Styles.Label>{t('notes.title')}</Styles.Label>
        {text.length > 0 && <Styles.Mark role="img" aria-label={t('notes.has')} />}
        <Styles.Symbol>{shown}</Styles.Symbol>
        <Styles.Chevron $open={open}>▲</Styles.Chevron>
      </Styles.Toggle>
      {open && (
        <Styles.Text
          aria-label={label}
          placeholder={t('notes.placeholder')}
          maxLength={NOTE_MAX_LENGTH}
          value={text}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Styles.Panel>
  )
}
