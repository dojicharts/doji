import styled from 'styled-components'

export const Root = styled.div`
  position: relative;
`

export const ActiveDot = styled.span`
  position: absolute;
  top: 4px;
  right: 4px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: ${(props) => props.theme.ui.accent};
  box-shadow: 0 0 0 1.5px ${(props) => props.theme.ui.panel};
`

export const Trigger = styled.button<{ $active: boolean }>`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 4px;
  color: ${(props) => (props.$active ? props.theme.ui.accent : 'inherit')};

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }

  &:hover ${ActiveDot} {
    box-shadow: 0 0 0 1.5px ${(props) => props.theme.ui.hover};
  }
`

export const Menu = styled.div`
  position: absolute;
  top: 32px;
  right: 0;
  z-index: 30;
  display: flex;
  flex-direction: column;
  width: max-content;
  min-width: 220px;
  max-height: calc(100vh - 96px);
  overflow-x: hidden;
  overflow-y: auto;
  padding: 6px;
  background: ${(props) => props.theme.ui.popup};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: 6px;
  box-shadow: 0 2px 8px ${(props) => props.theme.ui.shadow};
`

export const Item = styled.button<{ $active?: boolean }>`
  flex-shrink: 0;
  height: 30px;
  padding: 0 8px;
  border-radius: 4px;
  color: ${(props) => (props.$active ? props.theme.ui.accent : 'inherit')};
  text-align: left;
  white-space: nowrap;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }

  &:disabled {
    color: ${(props) => props.theme.ui.textMuted};
    cursor: default;
    background: none;
  }
`

export const Scope = styled.span`
  color: ${(props) => props.theme.ui.textMuted};
`

export const Divider = styled.div`
  flex-shrink: 0;
  height: 1px;
  margin: 4px 0;
  background: ${(props) => props.theme.ui.separator};
`

export const Caption = styled.div`
  flex-shrink: 0;
  overflow: hidden;
  padding: 4px 8px 6px;
  color: ${(props) => props.theme.ui.textMuted};
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
`
