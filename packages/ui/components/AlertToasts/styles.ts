import styled, { css } from 'styled-components'

// A notice widens the stack past its alerts, and what shows beside them must go on taking the pointer: only the toasts
// do. A narrow screen has no room in the chart for a notice, so there the stack spans the bottom of the screen, with the
// alerts still above it. Measured in the screen's own units: the top bar does not fit such a screen, which on a phone
// widens the page that "right" and "bottom" count from, out of sight.
const holdingNotice = css`
  pointer-events: none;

  @media (max-width: 600px) {
    position: fixed;
    top: calc(100dvh - 12px);
    bottom: auto;
    width: calc(100vw - 24px);
    max-height: calc(100dvh - 24px);
    transform: translateY(-100%);
  }
`

export const Stack = styled.div<{ $holdsNotice: boolean }>`
  position: absolute;
  left: 12px;
  bottom: 40px;
  z-index: 8;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  max-height: calc(100% - 80px);
  overflow-y: auto;

  ${(props) => props.$holdsNotice && holdingNotice}
`

// As wide as the widest alert, whatever else the stack holds.
export const Alerts = styled.div`
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  gap: 6px;
`

export const Toast = styled.div`
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 8px 8px 12px;
  border: 1px solid ${(props) => props.theme.ui.accent};
  border-radius: 6px;
  background: ${(props) => props.theme.ui.popup};
  box-shadow: 0 2px 8px ${(props) => props.theme.ui.shadow};
`

export const Time = styled.div`
  color: ${(props) => props.theme.ui.textMuted};
  font-variant-numeric: tabular-nums;
`

export const Close = styled.button`
  width: 22px;
  height: 22px;
  border-radius: 4px;
  color: ${(props) => props.theme.ui.textMuted};
  font-size: 16px;
  line-height: 1;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.text};
  }
`
