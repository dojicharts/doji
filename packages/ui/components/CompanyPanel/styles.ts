import styled from 'styled-components'

export const Body = styled.div`
  padding: 0 14px 12px;
`

export const Name = styled.div`
  margin-bottom: 6px;
  font-weight: 600;
`

export const Rows = styled.dl`
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 12px;
  margin: 0 0 8px;
  font-size: 12px;
`

export const Term = styled.dt`
  color: ${(props) => props.theme.ui.textMuted};
`

export const Value = styled.dd`
  margin: 0;
  text-align: right;
  font-variant-numeric: tabular-nums;
`

export const Summary = styled.p`
  display: -webkit-box;
  margin: 0 0 6px;
  overflow: hidden;
  color: ${(props) => props.theme.ui.textMuted};
  font-size: 12px;
  line-height: 1.45;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 5;
`

export const Site = styled.a`
  color: ${(props) => props.theme.ui.accent};
  font-size: 12px;
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`

export const Note = styled.div`
  color: ${(props) => props.theme.ui.textMuted};
  font-size: 12px;
`

export const Row = styled.div`
  display: contents;
`
