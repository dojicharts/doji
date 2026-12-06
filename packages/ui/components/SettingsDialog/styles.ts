import styled from 'styled-components'
import { RADIUS, SPACE, STRONG, font } from '../../theme/tokens'
import { CodeBox, MenuNote, MenuSection, WrappingActions } from '../TopBar/styles'

const NARROW = '@media (max-width: 600px)'

export const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
`

export const Dialog = styled.div`
  display: flex;
  flex-direction: column;
  width: 720px;
  max-width: calc(100vw - ${SPACE.xl + SPACE.sm}px);
  height: min(560px, calc(100vh - ${SPACE.xl + SPACE.sm}px));
  overflow: hidden;
  background: ${(props) => props.theme.ui.popup};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.md}px;
  box-shadow: 0 8px 28px ${(props) => props.theme.ui.shadow};
`

export const Header = styled.div`
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  height: 44px;
  padding: 0 ${SPACE.sm}px 0 ${SPACE.lg}px;
  border-bottom: 1px solid ${(props) => props.theme.ui.border};
`

export const Title = styled.h2`
  margin: 0;
  ${font('label')}
  font-weight: ${STRONG};
`

export const CloseButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: ${RADIUS.sm}px;
  color: ${(props) => props.theme.ui.textMuted};

  &:hover {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.text};
  }
`

export const Body = styled.div`
  display: grid;
  flex: 1;
  grid-template-columns: 168px minmax(0, 1fr);
  min-height: 0;

  ${NARROW} {
    grid-template-columns: 120px minmax(0, 1fr);
  }
`

export const Nav = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${SPACE.half}px;
  padding: ${SPACE.sm}px;
  overflow-y: auto;
  background: ${(props) => props.theme.ui.panel};
  border-right: 1px solid ${(props) => props.theme.ui.border};
`

export const Tab = styled.button`
  flex-shrink: 0;
  height: 32px;
  padding: 0 ${SPACE.md}px;
  border-radius: ${RADIUS.sm}px;
  color: ${(props) => props.theme.ui.text};
  text-align: left;
  ${font('body')}

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }

  &[aria-selected='true'] {
    background: ${(props) => props.theme.ui.active};
    color: ${(props) => props.theme.ui.accent};
  }
`

export const Panel = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${SPACE.half}px;
  min-width: 0;
  padding: ${SPACE.md}px ${SPACE.lg}px;
  overflow-y: auto;

  ${MenuNote}, ${CodeBox} {
    max-width: none;
  }

  ${WrappingActions} {
    padding-left: ${SPACE.sm}px;
  }

  & > ${MenuSection}:first-child,
  & > div:first-child > ${MenuSection}:first-child {
    margin-top: 0;
    border-top: none;
  }
`

export const Group = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${SPACE.half}px;
  margin-top: ${SPACE.sm}px;
  padding-top: ${SPACE.sm}px;
  border-top: 1px solid ${(props) => props.theme.ui.border};

  &:first-child {
    margin-top: 0;
    padding-top: 0;
    border-top: none;
  }
`

export const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${SPACE.sm}px;
  padding: ${SPACE.xs}px ${SPACE.sm}px;
`

export const ThemeGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: ${SPACE.half}px ${SPACE.sm}px;

  ${NARROW} {
    grid-template-columns: minmax(0, 1fr);
  }
`

export const Row = styled.div`
  display: grid;
  grid-template-columns: minmax(120px, 160px) minmax(0, 1fr);
  align-items: center;
  gap: ${SPACE.xs}px ${SPACE.md}px;
  padding: ${SPACE.sm}px;

  & + & {
    border-top: 1px solid ${(props) => props.theme.ui.border};
  }

  & > * {
    grid-column: 1 / -1;
  }

  & > ${MenuNote} {
    padding-right: 0;
    padding-left: 0;
  }

  ${NARROW} {
    grid-template-columns: minmax(0, 1fr);
  }
`

export const RowHead = styled.div`
  && {
    grid-column: 1;
    grid-row: 1;
  }
  min-width: 0;
`

export const RowName = styled.div`
  display: flex;
  align-items: center;
  gap: ${SPACE.xs}px;
  ${font('body')}
  font-weight: ${STRONG};
`

export const RowStatus = styled.div<{ $on?: boolean }>`
  display: flex;
  align-items: center;
  gap: ${SPACE.xs}px;
  color: ${(props) => (props.$on ? props.theme.ui.text : props.theme.ui.textMuted)};
  ${font('small')}

  &::before {
    content: '';
    display: ${(props) => (props.$on ? 'block' : 'none')};
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: ${(props) => props.theme.ui.up};
  }
`

export const InfoButton = styled.button`
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: ${RADIUS.pill}px;
  color: ${(props) => props.theme.ui.textMuted};

  &:hover,
  &[aria-expanded='true'] {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.text};
  }
`

export const RowHelp = styled.div`
  grid-row: 2;

  &[hidden] {
    display: none;
  }

  && + * {
    grid-column: 2;
    grid-row: 1;
  }

  ${NARROW} {
    grid-row: auto;

    && + * {
      grid-column: 1;
      grid-row: auto;
    }
  }
`
