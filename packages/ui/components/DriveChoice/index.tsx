import { useEffect, useId, useRef, useState } from 'react'
import type { GoogleApi, GoogleStatus } from '../../api/client'
import { useDoji } from '../../api/DojiContext'
import { focusedBefore, keepTabInside } from '../../domain/dialogFocus'
import { summaryText } from '../../domain/driveText'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type DriveChoiceProps = {
  email: string
  choice: NonNullable<GoogleStatus['choice']>
  // Told which question was left unanswered.
  onClose: (id: string) => void
  told: (status: GoogleStatus) => void
  api?: Pick<GoogleApi, 'choose' | 'signOut'>
}

// Asked in a window of its own, which does not go away by accident as a menu does: nothing syncs until it is answered.
export const DriveChoice = ({ email, choice, onClose, told, api: given }: DriveChoiceProps) => {
  const t = useT()
  const doji = useDoji()
  const api = given ?? doji.google
  const box = useRef<HTMLDivElement>(null)
  const [opener] = useState(focusedBefore)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const titleId = useId()
  // A ref too: two presses can land before the render that shows the first.
  const answering = useRef(false)

  useEffect(
    () => () => {
      // A window this one came up over is still there, and the keyboard goes back into it, not behind it.
      const underneath = opener?.isConnected && opener.closest('[aria-modal="true"]') ? opener : null
      // Otherwise to the account in the bar, which is where the question stays within reach.
      const home = underneath ?? document.querySelector<HTMLElement>('[data-account-control]') ?? opener
      home?.focus()
    },
    [opener],
  )

  // On the window, and on no answer, so that a key pressed twice never answers. Also when another question takes over.
  useEffect(() => {
    box.current?.focus()
  }, [choice.id])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // This window alone: whatever is under it, a menu or the replay, closes on Escape too.
      event.stopPropagation()
      onClose(choice.id)
    }
    // Before any other listener hears of it.
    window.addEventListener('keydown', closeOnEscape, true)
    return () => window.removeEventListener('keydown', closeOnEscape, true)
  }, [choice.id, onClose])

  const answer = (ask: () => Promise<GoogleStatus>) => {
    if (answering.current) return
    answering.current = true
    setBusy(true)
    setFailed(false)
    ask()
      .then(told, () => setFailed(true))
      .finally(() => {
        answering.current = false
        setBusy(false)
      })
  }

  const keep = (which: 'local' | 'drive', label: string) => (
    <Styles.Answer type="button" aria-disabled={busy} onClick={() => answer(() => api.choose(which, choice.id))}>
      {label}
    </Styles.Answer>
  )

  return (
    // A press beside the window leaves the keyboard in it.
    <Styles.Backdrop onMouseDown={(event) => event.target === event.currentTarget && event.preventDefault()}>
      <Styles.Box
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(event) => keepTabInside(event, box.current)}
      >
        <Styles.Title id={titleId}>{t('driveChoice.title')}</Styles.Title>
        <Styles.Text>{t('driveChoice.text', { email })}</Styles.Text>
        <Styles.Copies>
          <Styles.Copy>
            <Styles.CopyName>{t('driveChoice.thisComputer')}</Styles.CopyName>
            {summaryText(t, choice.local)}
          </Styles.Copy>
          <Styles.Copy>
            <Styles.CopyName>Google Drive</Styles.CopyName>
            {summaryText(t, choice.drive)}
          </Styles.Copy>
        </Styles.Copies>
        <Styles.Hint>{t('driveChoice.backupKept')}</Styles.Hint>
        {failed && <Styles.Problem role="alert">{t('driveChoice.unreached')}</Styles.Problem>}
        <Styles.Actions>
          {keep('local', t('driveChoice.keepLocal'))}
          {keep('drive', t('driveChoice.keepDrive'))}
        </Styles.Actions>
        <Styles.SignOut type="button" aria-disabled={busy} onClick={() => answer(() => api.signOut())}>
          {t('driveChoice.signOut')}
        </Styles.SignOut>
      </Styles.Box>
    </Styles.Backdrop>
  )
}
