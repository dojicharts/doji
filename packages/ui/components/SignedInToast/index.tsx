import * as Styles from './styles'

type SignedInToastProps = {
  email: string
  onDismiss: () => void
}

// Said once after signing in, which brings the person back to a page that looks as before. It stays until dismissed.
export const SignedInToast = ({ email, onDismiss }: SignedInToastProps) => (
  <Styles.Notice role="status">
    <Styles.Text>{`Signed in as ${email}. doji will keep your settings in your Drive.`}</Styles.Text>
    <Styles.Ok type="button" onClick={onDismiss}>
      OK
    </Styles.Ok>
  </Styles.Notice>
)
