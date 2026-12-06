import styled from 'styled-components'

export const Text = styled.textarea`
  flex: 1 1 150px;
  min-height: 60px;
  margin: 0 10px 10px;
  padding: 8px;
  resize: none;
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: 4px;
  background: ${(props) => props.theme.ui.bg};
  color: ${(props) => props.theme.ui.text};
  font: inherit;
  line-height: 1.45;

  &:focus {
    border-color: ${(props) => props.theme.ui.accent};
    outline: none;
  }
`
