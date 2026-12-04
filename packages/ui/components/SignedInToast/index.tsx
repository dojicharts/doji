import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type SignedInToastProps = {
  email: string
  onDismiss: () => void
}

type NoticeToastProps = {
  text: string
  onDismiss: () => void
}

// A thing to be read once, over the chart. It stays until dismissed.
export const NoticeToast = ({ text, onDismiss }: NoticeToastProps) => (
  <Styles.Notice role="status">
    <Styles.Text>{text}</Styles.Text>
    <Styles.Ok type="button" onClick={onDismiss}>
      OK
    </Styles.Ok>
  </Styles.Notice>
)

// Said once after signing in, which brings the person back to a page that looks as before. It stays until dismissed.
export const SignedInToast = ({ email, onDismiss }: SignedInToastProps) => {
  const t = useT()
  return <NoticeToast text={t('signedIn.text', { email })} onDismiss={onDismiss} />
}
