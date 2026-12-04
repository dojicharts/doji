import { useEffect, useRef, useState } from 'react'
import type { MessageKey } from '../../../shared/i18n/translate'
import { focusedBefore, keepTabInside } from '../../domain/dialogFocus'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type ShortcutsDialogProps = { onClose: () => void }

type Keys = string | { text: MessageKey }

type Group = { title: MessageKey; shortcuts: [Keys, MessageKey][] }

const GROUPS: Group[] = [
  {
    title: 'shortcuts.drawing',
    shortcuts: [
      ['Alt+T', 'shortcuts.trendLine'],
      ['Alt+H', 'shortcuts.horizontalLine'],
      ['Alt+C', 'shortcuts.channel'],
      ['Alt+R', 'shortcuts.rectangle'],
      ['Alt+M', 'shortcuts.measure'],
      ['Esc', 'shortcuts.cursor'],
      [{ text: 'shortcuts.keys.delete' }, 'shortcuts.deleteDrawing'],
      ['Cmd+Z / Ctrl+Z', 'shortcuts.undo'],
      ['Cmd+Shift+Z / Ctrl+Y', 'shortcuts.redo'],
    ],
  },
  {
    title: 'shortcuts.search',
    shortcuts: [
      ['A–Z / 0–9', 'shortcuts.searchSymbol'],
      [{ text: 'shortcuts.keys.enter' }, 'shortcuts.openResult'],
    ],
  },
  {
    title: 'shortcuts.watchlist',
    shortcuts: [
      ['↑ / ↓', 'shortcuts.stepSymbol'],
      ['Alt+W', 'shortcuts.toggleList'],
    ],
  },
  {
    title: 'shortcuts.replay',
    shortcuts: [
      ['→', 'shortcuts.nextBar'],
      ['Esc', 'shortcuts.leaveReplay'],
    ],
  },
  { title: 'shortcuts.help', shortcuts: [['?', 'shortcuts.thisList']] },
]

export const ShortcutsDialog = ({ onClose }: ShortcutsDialogProps) => {
  const t = useT()
  const dialogRef = useRef<HTMLDivElement>(null)
  const [opener] = useState(focusedBefore)

  useEffect(() => () => opener?.focus(), [opener])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  return (
    <Styles.Backdrop onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <Styles.Dialog ref={dialogRef} role="dialog" aria-modal="true" aria-label={t('shortcuts.title')} onKeyDown={(event) => keepTabInside(event, dialogRef.current)}>
        <Styles.Title>{t('shortcuts.title')}</Styles.Title>
        <Styles.Groups>
          {GROUPS.map((group) => (
            <Styles.Group key={group.title}>
              <Styles.GroupTitle>{t(group.title)}</Styles.GroupTitle>
              <Styles.Table>
                <tbody>
                  {group.shortcuts.map(([keys, what]) => (
                    <tr key={what}>
                      <Styles.Keys>
                        <kbd>{typeof keys === 'string' ? keys : t(keys.text)}</kbd>
                      </Styles.Keys>
                      <Styles.What>{t(what)}</Styles.What>
                    </tr>
                  ))}
                </tbody>
              </Styles.Table>
            </Styles.Group>
          ))}
        </Styles.Groups>
        <Styles.Footer>
          <Styles.Button type="button" autoFocus onClick={onClose}>
            {t('shortcuts.close')}
          </Styles.Button>
        </Styles.Footer>
      </Styles.Dialog>
    </Styles.Backdrop>
  )
}
