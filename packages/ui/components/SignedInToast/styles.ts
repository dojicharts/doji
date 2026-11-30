import styled from 'styled-components'
import { ActionButton } from '../../styles'
import { Toast } from '../AlertToasts/styles'

export const Notice = styled(Toast)`
  flex-shrink: 0;
  max-width: 480px;
  /* As far from the right edge of the chart as the stack is from the left one. */
  margin-right: 12px;
  line-height: 1.4;

  /* The stack that holds it spans a narrow screen, and so does it. */
  @media (max-width: 600px) {
    align-self: stretch;
    max-width: none;
    margin-right: 0;
  }
`

export const Text = styled.div`
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
`

export const Ok = styled(ActionButton)`
  flex: none;
  height: 28px;
  padding: 0 12px;
`
