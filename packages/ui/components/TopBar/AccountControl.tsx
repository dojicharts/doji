import type { Ref } from 'react'
import { type DriveLook, initialOf } from '../../domain/driveLook'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type AccountControlProps = {
  look: DriveLook
  email: string | null
  expanded: boolean
  onToggle: () => void
  ref?: Ref<HTMLButtonElement>
}

const CloudIcon = () => (
  <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M5.5 14h7a3.1 3.1 0 0 0 .4-6.2A4.2 4.2 0 0 0 4.8 7.3 3.4 3.4 0 0 0 5.5 14z" strokeLinejoin="round" />
  </svg>
)

// The end of the top bar: the offer to sign in, or who is signed in and how Google Drive stands. One button whatever it
// shows, so that the keyboard stays on it as that changes.
export const AccountControl = ({ look, email, expanded, onToggle, ref }: AccountControlProps) => {
  const t = useT()
  return (
    <Styles.AccountButton
      ref={ref}
      type="button"
      $signIn={look.look === 'signIn'}
      aria-label={look.label}
      title={look.label}
      aria-expanded={expanded}
      onClick={onToggle}
      // Where a window that closes puts the keyboard back.
      data-account-control
    >
      {look.look === 'signIn' && (
        <>
          <CloudIcon />
          <Styles.SignInLabel>{t('account.signIn')}</Styles.SignInLabel>
        </>
      )}
      {look.look === 'signingIn' && <Styles.Ring />}
      {look.look === 'account' && email && look.mark && (
        <Styles.Avatar>
          {initialOf(email)}
          <Styles.Mark $kind={look.mark} data-mark={look.mark} />
        </Styles.Avatar>
      )}
    </Styles.AccountButton>
  )
}
