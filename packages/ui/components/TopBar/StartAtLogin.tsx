import { useEffect, useState } from 'react'
import { useDoji } from '../../api/DojiContext'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

export const StartAtLogin = () => {
  const t = useT()
  const { desktop } = useDoji()
  const [on, setOn] = useState<boolean | null>(null)
  const [failed, setFailed] = useState(false)
  const [unread, setUnread] = useState(false)

  useEffect(() => {
    if (!desktop) return
    let current = true
    desktop.startAtLogin.get().then(
      (known) => {
        if (current) setOn(known)
      },
      () => {
        if (!current) return
        setOn(false)
        setUnread(true)
      },
    )
    return () => {
      current = false
    }
  }, [desktop])

  if (!desktop) return null

  const change = (wanted: boolean): void => {
    const before = on
    setFailed(false)
    setUnread(false)
    setOn(wanted)
    desktop.startAtLogin.set(wanted).then(setOn, () => {
      setOn(before)
      setFailed(true)
    })
  }

  return (
    <>
      <Styles.MenuRow>
        <input type="checkbox" checked={on === true} disabled={on === null} onChange={(event) => change(event.target.checked)} />
        <Styles.RowLabel>{t('startAtLogin.label')}</Styles.RowLabel>
      </Styles.MenuRow>
      {unread && (
        <Styles.MenuNote role="alert" $danger>
          {t('startAtLogin.unread')}
        </Styles.MenuNote>
      )}
      {failed && (
        <Styles.MenuNote role="alert" $danger>
          {t('startAtLogin.failed')}
        </Styles.MenuNote>
      )}
    </>
  )
}
