import { type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, useEffect, useId, useRef, useState } from 'react'
import { focusedBefore, keepTabInside } from '../../domain/dialogFocus'
import * as Styles from './styles'

type RevokeAccessDialogProps = { onCancel: () => void; onConfirm: () => void }

export const RevokeAccessDialog = ({ onCancel, onConfirm }: RevokeAccessDialogProps) => {
  const dialogRef = useRef<HTMLDivElement>(null)
  const [opener] = useState(focusedBefore)
  const titleId = useId()
  const textId = useId()

  useEffect(() => () => opener?.focus(), [opener])

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      // The menu it was opened from closes with Escape too, and must stay open: only this window closes.
      event.stopPropagation()
      onCancel()
      return
    }
    keepTabInside(event, dialogRef.current)
  }

  // Closes on the click and not on the press: a window gone by the press leaves the page outside the menu by the time the
  // press reaches it, and that menu would close too. Only a press and a click that both began on the backdrop count, so
  // that dragging out of the window does not close it.
  const pressedOnBackdrop = useRef(false)
  const onBackdropPress = (event: ReactPointerEvent) => {
    pressedOnBackdrop.current = event.target === event.currentTarget
  }
  const onBackdropClick = (event: ReactMouseEvent) => {
    if (event.target === event.currentTarget && pressedOnBackdrop.current) onCancel()
    pressedOnBackdrop.current = false
  }

  return (
    <Styles.Backdrop onPointerDown={onBackdropPress} onClick={onBackdropClick}>
      <Styles.Dialog
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        onKeyDown={onKeyDown}
      >
        <Styles.Title id={titleId}>Revoke access?</Styles.Title>
        <Styles.Text id={textId}>
          Remove doji's access to your Google Drive? Every computer you use doji on stops syncing and has to sign in again. Your file stays in
          your Drive.
        </Styles.Text>
        <Styles.Footer>
          <Styles.Button type="button" autoFocus onClick={onCancel}>
            Cancel
          </Styles.Button>
          <Styles.Button type="button" $danger onClick={onConfirm}>
            Revoke access
          </Styles.Button>
        </Styles.Footer>
      </Styles.Dialog>
    </Styles.Backdrop>
  )
}
