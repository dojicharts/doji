import styled from 'styled-components'
import { RADIUS, SPACE, font } from '../../theme/tokens'

export const Group = styled.div`
  display: flex;
  gap: ${SPACE.half}px;
  padding: ${SPACE.half}px;
  background: ${(props) => props.theme.ui.bg};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.sm}px;
`

export const Segment = styled.label`
  position: relative;
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  height: 26px;
`

export const Choice = styled.input`
  position: absolute;
  inset: 0;
  margin: 0;
  opacity: 0;
  cursor: pointer;

  &:checked + span {
    background: ${(props) => props.theme.ui.active};
    color: ${(props) => props.theme.ui.accent};
  }

  &:focus-visible + span {
    outline: 2px solid ${(props) => props.theme.ui.accent};
    outline-offset: 0;
  }
`

export const Face = styled.span`
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-width: 0;
  padding: 0 ${SPACE.xs}px;
  border-radius: ${RADIUS.sm}px;
  color: ${(props) => props.theme.ui.textMuted};
  ${font('body')}
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  input:not(:checked):hover + & {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.text};
  }
`
