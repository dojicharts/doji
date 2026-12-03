import styled from 'styled-components'
import { Dialog } from '../ShortcutsDialog/styles'

export { Backdrop } from '../ShortcutsDialog/styles'

export const Box = styled(Dialog)`
  width: 340px;
  line-height: 1.45;

  /* The window holds the keyboard as it opens, and is not a control: its buttons have the ring. */
  &:focus-visible {
    outline-style: none;
  }
`

export const Title = styled.h2`
  margin: 0;
  font-size: 14px;
`

export const Text = styled.p`
  margin: 0;
  overflow-wrap: anywhere;
`

export const Copies = styled.div`
  display: grid;
  gap: 6px;
`

export const Copy = styled.div`
  padding: 8px 10px;
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: 6px;
  font-size: 12px;
`

export const CopyName = styled.div`
  font-size: 13px;
  font-weight: 600;
`

export const Hint = styled(Text)`
  color: ${(props) => props.theme.ui.textMuted};
  font-size: 12px;
`

export const Problem = styled(Text)`
  color: ${(props) => props.theme.ui.down};
`

export const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`

// Outlined and alike: neither copy is the one to take.
export const Answer = styled.button`
  flex: 1 1 0;
  height: 32px;
  padding: 0 8px;
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: 6px;
  background: ${(props) => props.theme.ui.hover};
  color: ${(props) => props.theme.ui.text};
  white-space: nowrap;

  &[aria-disabled='true'] {
    opacity: 0.5;
    cursor: default;
  }
`

export const SignOut = styled.button`
  align-self: flex-end;
  padding: 4px 8px;
  color: ${(props) => props.theme.ui.textMuted};

  &[aria-disabled='true'] {
    opacity: 0.5;
    cursor: default;
  }
`
