import styled from 'styled-components'

export const Body = styled.div`
  padding: 0 14px 12px;
`

export const Note = styled.div`
  color: ${(props) => props.theme.ui.textMuted};
  font-size: 12px;
`

export const List = styled.ul`
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
`

export const Headline = styled.a`
  display: block;
  color: ${(props) => props.theme.ui.text};
  font-size: 13px;
  line-height: 1.35;
  text-decoration: none;

  &:hover {
    color: ${(props) => props.theme.ui.accent};
  }
`

export const Meta = styled.div`
  margin-top: 2px;
  color: ${(props) => props.theme.ui.textMuted};
  font-size: 11px;
`
