import styled from 'styled-components'
import { RADIUS, SPACE } from '../../theme/tokens'

export const Palette = styled.div`
  display: grid;
  grid-template-columns: repeat(9, 18px);
  gap: ${SPACE.sm}px;
  align-items: center;
`

export const Swatch = styled.button<{ $color: string }>`
  width: 18px;
  height: 18px;
  border-radius: ${RADIUS.pill}px;
  background: ${(props) => props.$color};
  border: 1px solid ${(props) => props.theme.ui.border};

  &[aria-pressed='true'] {
    box-shadow: 0 0 0 2px ${(props) => props.theme.ui.accent};
  }
`

export const Free = styled.input<{ $active: boolean }>`
  width: 18px;
  height: 18px;
  padding: 3px;
  background: conic-gradient(#f23645, #fdd835, #00e676, #00bcd4, #2962ff, #e91e63, #f23645);
  border: none;
  border-radius: ${RADIUS.pill}px;
  cursor: pointer;
  ${(props) => props.$active && `box-shadow: 0 0 0 2px ${props.theme.ui.accent};`}

  &::-webkit-color-swatch-wrapper {
    padding: 0;
  }

  &::-webkit-color-swatch {
    border: 1px solid ${(props) => props.theme.ui.popup};
    border-radius: ${RADIUS.pill}px;
  }

  &::-moz-color-swatch {
    border: 1px solid ${(props) => props.theme.ui.popup};
    border-radius: ${RADIUS.pill}px;
  }
`
