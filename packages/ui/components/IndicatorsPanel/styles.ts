import styled from 'styled-components'
import { withAlpha } from '../../theme/alpha'
import { RADIUS, SPACE, STRONG, font } from '../../theme/tokens'

const CLEAR_ICON =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12'%3E%3Cpath d='M2 2l8 8M10 2l-8 8' stroke='black' stroke-width='1.6' fill='none'/%3E%3C/svg%3E\")"

export const Root = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
`

export const Header = styled.div`
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: ${SPACE.sm}px;
  padding: ${SPACE.xs}px ${SPACE.sm}px ${SPACE.sm}px;
`

export const TitleLine = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: ${SPACE.sm}px;
`

export const Title = styled.div`
  ${font('label')}
  font-weight: ${STRONG};
`

export const Count = styled.div`
  color: ${(props) => props.theme.ui.textMuted};
  ${font('small')}
`

export const Search = styled.input`
  width: 100%;
  height: 28px;
  padding: 0 ${SPACE.sm}px;
  background: ${(props) => props.theme.ui.bg};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.sm}px;
  ${font('body')}

  &:focus {
    border-color: ${(props) => props.theme.ui.accent};
    outline: none;
  }

  &::-webkit-search-cancel-button {
    appearance: none;
    width: 12px;
    height: 12px;
    background: ${(props) => props.theme.ui.textMuted};
    mask: ${CLEAR_ICON} center / contain no-repeat;
    cursor: pointer;
  }
`

export const ListArea = styled.div`
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
`

export const List = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
`

// A fade at the foot of the list tells that there is more under the last row.
export const MoreBelow = styled.div<{ $on: boolean }>`
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 28px;
  background: linear-gradient(to bottom, ${(props) => withAlpha(props.theme.ui.popup, 0)}, ${(props) => props.theme.ui.popup});
  opacity: ${(props) => (props.$on ? 1 : 0)};
  transition: opacity 120ms;
  pointer-events: none;
`

export const Group = styled.div`
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
`

export const Empty = styled.div`
  padding: ${SPACE.lg}px ${SPACE.sm}px;
  color: ${(props) => props.theme.ui.textMuted};
  text-align: center;
`

export const Row = styled.div`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: ${SPACE.xs}px;
  height: 30px;
  padding-right: ${SPACE.xs}px;
  border-radius: ${RADIUS.sm}px;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }
`

export const Toggle = styled.label`
  display: flex;
  flex: 1;
  align-items: center;
  gap: ${SPACE.sm}px;
  min-width: 0;
  height: 100%;
  padding: 0 ${SPACE.sm}px;
  cursor: pointer;
`

export const Name = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

export const Switch = styled.input`
  flex-shrink: 0;
  position: relative;
  appearance: none;
  width: 28px;
  height: 16px;
  margin: 0;
  border-radius: ${RADIUS.pill}px;
  background: ${(props) => props.theme.ui.textMuted};
  cursor: pointer;
  transition: background 120ms;

  &::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 12px;
    height: 12px;
    border-radius: ${RADIUS.pill}px;
    background: ${(props) => props.theme.ui.popup};
    transition: transform 120ms;
  }

  &:checked {
    background: ${(props) => props.theme.ui.accent};
  }

  &:checked::after {
    transform: translateX(12px);
  }

  &:focus-visible {
    outline: 2px solid ${(props) => props.theme.ui.accent};
    outline-offset: 2px;
  }
`

export const Dot = styled.span<{ $color: string }>`
  flex-shrink: 0;
  width: 10px;
  height: 10px;
  margin-left: ${SPACE.xs}px;
  border-radius: ${RADIUS.pill}px;
  background: ${(props) => props.$color};
`

export const AverageName = styled.div`
  flex: 1;
  min-width: 0;
  padding-left: ${SPACE.xs}px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

export const IconButton = styled.button`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: ${RADIUS.sm}px;
  color: ${(props) => props.theme.ui.textMuted};

  &:hover {
    background: ${(props) => props.theme.ui.active};
    color: ${(props) => props.theme.ui.text};
  }

  &:focus-visible {
    outline: 2px solid ${(props) => props.theme.ui.accent};
  }
`

export const AddRow = styled.div`
  flex-shrink: 0;
  padding: ${SPACE.xs}px ${SPACE.sm}px;

  & > button {
    width: 100%;
  }
`

export const SettingsHeader = styled.div`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: ${SPACE.xs}px;
  padding: ${SPACE.xs}px ${SPACE.xs}px ${SPACE.sm}px;
  border-bottom: 1px solid ${(props) => props.theme.ui.border};
  ${font('label')}
  font-weight: ${STRONG};
`

export const SettingsBody = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-top: ${SPACE.sm}px;
`

export const Footer = styled.div`
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: ${SPACE.sm}px;
  padding: ${SPACE.sm}px ${SPACE.sm}px ${SPACE.xs}px;
  border-top: 1px solid ${(props) => props.theme.ui.border};
`

export const Question = styled.div`
  color: ${(props) => props.theme.ui.text};
  ${font('body')}
`

export const FooterActions = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: ${SPACE.sm}px;
`

export const SectionTitle = styled.div<{ $first?: boolean }>`
  padding: ${(props) => (props.$first ? SPACE.xs : SPACE.sm)}px ${SPACE.sm}px ${SPACE.xs}px;
  border-top: ${(props) => (props.$first ? 'none' : `1px solid ${props.theme.ui.border}`)};
  margin-top: ${(props) => (props.$first ? 0 : SPACE.xs)}px;
  color: ${(props) => props.theme.ui.textMuted};
  ${font('caption')}
`
