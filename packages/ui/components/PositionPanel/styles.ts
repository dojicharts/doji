import styled from 'styled-components'

export const Panel = styled.div`
  display: flex;
  flex-direction: column;
`

export const Summary = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 10px 8px;
`

export const Gain = styled.div<{ $color: string }>`
  color: ${(props) => props.$color};
  font-variant-numeric: tabular-nums;
`

export const Muted = styled.div`
  color: ${(props) => props.theme.ui.textMuted};
`

export const Form = styled.form`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 8px;
  align-items: end;
  padding: 0 10px 10px;
`

export const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: ${(props) => props.theme.ui.textMuted};
  font-size: 11px;
`

export const Input = styled.input`
  width: 100%;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: 4px;
  background: ${(props) => props.theme.ui.bg};
  color: ${(props) => props.theme.ui.text};
  font: inherit;

  &:focus {
    border-color: ${(props) => props.theme.ui.accent};
    outline: none;
  }
`

export const Remove = styled.button`
  grid-column: 1 / -1;
  justify-self: end;
  height: 24px;
  padding: 0 8px;
  border-radius: 4px;
  color: ${(props) => props.theme.ui.textMuted};
  white-space: nowrap;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.down};
  }
`
