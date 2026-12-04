import type { ReactNode } from 'react'
import type { FiredNotice } from '../../hooks/useAlerts'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type AlertToastsProps = {
  fired: FiredNotice[]
  onDismiss: (id: string) => void
  // Another notice, stacked after the alerts so that neither covers the other.
  children?: ReactNode
}

export const AlertToasts = ({ fired, onDismiss, children }: AlertToastsProps) => {
  const t = useT()
  return (
    <Styles.Stack $holdsNotice={Boolean(children)}>
      {fired.length > 0 && (
        <Styles.Alerts>
          {fired.map((notice) => (
            <Styles.Toast key={notice.id} role="status">
              <div>{notice.text}</div>
              <Styles.Time>{notice.time}</Styles.Time>
              <Styles.Close type="button" aria-label={t('alertToasts.dismiss', { text: notice.text })} onClick={() => onDismiss(notice.id)}>
                ×
              </Styles.Close>
            </Styles.Toast>
          ))}
        </Styles.Alerts>
      )}
      {children}
    </Styles.Stack>
  )
}
