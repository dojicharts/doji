import styled from 'styled-components'
import { font, SPACE } from '../../theme/tokens'

const BAR_HEIGHT = 32

export const Root = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  border-top: ${(props) => props.theme.ui.gap}px solid ${(props) => props.theme.ui.separator};
`

export const Label = styled.span``

export const Mark = styled.span`
  position: absolute;
  top: 6px;
  right: 1px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: ${(props) => props.theme.ui.accent};
`

export const Bar = styled.div`
  display: flex;
  align-items: center;
  flex-shrink: 0;
  height: ${BAR_HEIGHT}px;
  background: ${(props) => props.theme.ui.panel};

  &[data-compact] ${Label} {
    display: none;
  }

  &[data-compact] ${Mark} {
    right: 4px;
  }
`

export const Tabs = styled.div`
  display: flex;
  align-items: center;
  flex-shrink: 0;
  height: 100%;
`

export const Tab = styled.button`
  position: relative;
  display: flex;
  align-items: center;
  flex-shrink: 0;
  gap: ${SPACE.xs}px;
  height: ${BAR_HEIGHT}px;
  padding: 0 ${SPACE.sm}px;
  color: ${(props) => props.theme.ui.textMuted};
  white-space: nowrap;
  ${font('body')}

  &:hover {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.text};
  }

  &[aria-selected='true'] {
    color: ${(props) => props.theme.ui.text};
  }

  &[aria-selected='true']::after {
    content: '';
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    height: 2px;
    background: ${(props) => props.theme.ui.accent};
  }
`

export const Symbol = styled.div`
  min-width: 0;
  margin-left: auto;
  padding: 0 14px 0 ${SPACE.sm}px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: ${(props) => props.theme.ui.textMuted};
  ${font('small')}
`

export const Body = styled.div<{ $height: number | undefined }>`
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding-top: ${SPACE.sm}px;
  ${(props) => (props.$height === undefined ? 'max-height: 45vh;' : `height: ${props.$height}px; max-height: 60vh;`)}
`

export const Handle = styled.div<{ $active: boolean }>`
  position: absolute;
  top: ${(props) => -4 - props.theme.ui.gap / 2}px;
  right: 0;
  left: 0;
  z-index: 5;
  height: 8px;
  cursor: row-resize;
  touch-action: none;

  &::after {
    content: '';
    position: absolute;
    top: 3px;
    right: 0;
    left: 0;
    height: 2px;
    background: ${(props) => (props.$active ? props.theme.ui.accent : 'transparent')};
  }

  &:hover::after,
  &:focus-visible::after {
    background: ${(props) => props.theme.ui.accent};
  }

  &:focus-visible {
    outline: none;
  }
`

export const Shield = styled.div`
  position: fixed;
  inset: 0;
  z-index: 40;
  cursor: row-resize;
`
