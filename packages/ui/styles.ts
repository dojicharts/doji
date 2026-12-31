import styled, { css } from 'styled-components'
import { RADIUS, SPACE, font } from './theme/tokens'

type LayoutProps = { $listWidth: number; $list?: boolean }

const areasOf = ({ $list = true }: LayoutProps): string => {
  const across = (name: string) => `'${Array.from({ length: $list ? 3 : 2 }, () => name).join(' ')}'`
  const rows = [across('top'), $list ? `'tools chart list'` : `'tools chart'`]
  return rows.join(' ')
}

export const Layout = styled.div<LayoutProps>`
  display: grid;
  grid-template-columns: ${(props) => (props.$list === false ? '52px minmax(0, 1fr)' : `52px minmax(0, 1fr) min(${props.$listWidth}px, 60vw)`)};
  grid-template-rows: 38px minmax(0, 1fr);
  grid-template-areas: ${areasOf};
  gap: ${(props) => props.theme.ui.gap}px;
  height: 100%;
  background: ${(props) => props.theme.ui.separator};
`

export const Top = styled.div`
  grid-area: top;
  min-width: 0;
`

export const Tools = styled.div`
  grid-area: tools;
`

export const Chart = styled.main`
  grid-area: chart;
  display: flex;
  flex-direction: column;
  position: relative;
  min-width: 0;
  min-height: 0;
  background: ${(props) => props.theme.chart.bg};
`

export const HistoryNotice = styled.div`
  padding: ${SPACE.xs}px ${SPACE.md}px;
  text-align: center;
  background: ${(props) => props.theme.ui.panel};
  border-bottom: 1px solid ${(props) => props.theme.ui.border};
  color: ${(props) => props.theme.ui.text};
  ${font('body')}
`

export const Panes = styled.div`
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
`

export const Pane = styled.div<{ $second?: boolean }>`
  position: relative;
  flex: 1;
  min-width: 0;
  border-left: ${(props) => (props.$second ? `${props.theme.ui.gap}px solid ${props.theme.ui.separator}` : 'none')};
`

export const List = styled.aside`
  grid-area: list;
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: ${(props) => props.theme.ui.panel};
`

export const Message = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: ${(props) => props.theme.ui.text};
  font-size: 14px;
`

// A message that may not fit the window, which has no scroll of its own.
export const ScrollingMessage = styled(Message)`
  justify-content: safe center;
  overflow: auto;
  padding: 16px 0;

  & > * {
    flex-shrink: 0;
  }
`

export const MessageText = styled.p<{ $danger?: boolean }>`
  max-width: 460px;
  margin: 0;
  padding: 0 16px;
  text-align: center;
  line-height: 1.5;
  color: ${(props) => (props.$danger ? props.theme.ui.down : 'inherit')};
`

const buttonMetrics = css<{ $compact?: boolean }>`
  height: ${(props) => (props.$compact ? 28 : 32)}px;
  padding: 0 ${(props) => (props.$compact ? SPACE.md : SPACE.lg)}px;
  border-radius: ${RADIUS.md}px;
  ${font('body')}

  /* The ring has the button's own colour: inside it, nobody would see it. */
  &:focus-visible {
    outline-offset: 2px;
  }

  &[aria-disabled='true'],
  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`

export const ActionButton = styled.button<{ $compact?: boolean }>`
  background: ${(props) => props.theme.ui.accent};
  color: ${(props) => props.theme.ui.onAccent};
  ${buttonMetrics}
`

export const SecondaryButton = styled.button<{ $compact?: boolean }>`
  border: 1px solid ${(props) => props.theme.ui.border};
  background: transparent;
  color: ${(props) => props.theme.ui.text};
  ${buttonMetrics}

  &:hover:not(:disabled, [aria-disabled='true']) {
    background: ${(props) => props.theme.ui.hover};
  }
`

export const FullScreen = styled.div`
  position: fixed;
  inset: 0;
`
