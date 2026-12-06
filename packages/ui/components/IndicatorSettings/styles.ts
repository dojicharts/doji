import styled from 'styled-components'
import { RADIUS, SPACE } from '../../theme/tokens'

export const Fields = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${SPACE.half}px;
`

export const Field = styled.div`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: ${SPACE.sm}px;
  min-height: 30px;
  padding: 0 ${SPACE.sm}px;
`

export const Check = styled.label`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: ${SPACE.sm}px;
  height: 30px;
  padding: 0 ${SPACE.sm}px;
  border-radius: ${RADIUS.sm}px;
  cursor: pointer;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }
`

export const Label = styled.div`
  flex: 1;
`

export const Block = styled.div`
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: ${SPACE.xs}px;
  padding: ${SPACE.xs}px ${SPACE.sm}px;
`

export const Caption = styled.div`
  color: ${(props) => props.theme.ui.textMuted};
`

export const TypeField = styled.div`
  width: 112px;
`

export const Widths = styled.div`
  display: flex;
  gap: ${SPACE.xs}px;
`

export const WidthButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 24px;
  border-radius: ${RADIUS.sm}px;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }

  &[aria-pressed='true'] {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.accent};
  }
`

export const WidthSample = styled.div<{ $width: number }>`
  width: 20px;
  height: ${(props) => props.$width}px;
  border-radius: 2px;
  background: currentColor;
`
