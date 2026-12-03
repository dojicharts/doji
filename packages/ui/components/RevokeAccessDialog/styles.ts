import styled from 'styled-components'

export const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 16vh;
  background: rgba(0, 0, 0, 0.45);
`

export const Dialog = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 400px;
  max-width: calc(100vw - 32px);
  padding: 16px;
  background: ${(props) => props.theme.ui.popup};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: 8px;
  box-shadow: 0 8px 28px ${(props) => props.theme.ui.shadow};
  color: ${(props) => props.theme.ui.text};

  &:focus {
    outline: none;
  }
`

export const Title = styled.div`
  font-size: 16px;
  font-weight: 600;
`

export const Text = styled.p`
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
`

export const Footer = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
`

export const Button = styled.button<{ $danger?: boolean }>`
  height: 30px;
  padding: 0 14px;
  border-radius: 6px;
  border: 1px solid ${(props) => (props.$danger ? props.theme.ui.down : props.theme.ui.border)};
  background: ${(props) => (props.$danger ? props.theme.ui.down : 'transparent')};
  color: ${(props) => (props.$danger ? props.theme.ui.onAccent : props.theme.ui.textMuted)};

  &:hover {
    background: ${(props) => (props.$danger ? props.theme.ui.down : props.theme.ui.hover)};
  }
`
