import { type ReactNode, forwardRef, useId, useState } from 'react'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type SettingRowProps = {
  name: string
  status: string
  on?: boolean
  help?: string
  children: ReactNode
}

const InfoIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
    <circle cx="7" cy="7" r="5.8" />
    <path d="M7 6.2v3.6" strokeLinecap="round" />
    <circle cx="7" cy="4.2" r="0.4" fill="currentColor" />
  </svg>
)

export const SettingRow = forwardRef<HTMLDivElement, SettingRowProps>(({ name, status, on = false, help, children }, ref) => {
  const t = useT()
  const nameId = useId()
  const helpId = useId()
  const [open, setOpen] = useState(false)
  const label = t('settings.about', { name })

  return (
    <Styles.Row ref={ref} role="group" aria-labelledby={nameId}>
      <Styles.RowHead>
        <Styles.RowName>
          <span id={nameId}>{name}</span>
          {help && (
            <Styles.InfoButton type="button" aria-label={label} title={label} aria-expanded={open} aria-controls={helpId} onClick={() => setOpen(!open)}>
              <InfoIcon />
            </Styles.InfoButton>
          )}
        </Styles.RowName>
        <Styles.RowStatus $on={on}>{status}</Styles.RowStatus>
      </Styles.RowHead>
      <Styles.RowHelp id={helpId} hidden={!open || !help}>
        {help}
      </Styles.RowHelp>
      {children}
    </Styles.Row>
  )
})
SettingRow.displayName = 'SettingRow'
