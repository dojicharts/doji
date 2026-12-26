import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

// From the version, which is signed, and not from the notes of the update manifest, which are not.
const releaseOf = (version: string): string => `https://github.com/dojicharts/doji/releases/tag/v${version}`

export type NewVersion = { version: string; restarting: boolean; onRestart: () => void; onDismiss: () => void }

type UpdateNoticeProps = NewVersion & {
  // Whether there is a red notice too, which then takes the room of the words when there is not enough.
  besideNotice: boolean
}

export const UpdateNotice = ({ version, restarting, onRestart, onDismiss, besideNotice }: UpdateNoticeProps) => {
  const t = useT()
  const ready = t('update.ready', { version })
  return (
    <Styles.Update role="status" $besideNotice={besideNotice}>
      <Styles.UpdateText $besideNotice={besideNotice}>
        <span title={ready}>{ready}</span>
        <a href={releaseOf(version)} target="_blank" rel="noreferrer">
          {t('update.whatsNew')}
        </a>
      </Styles.UpdateText>
      <Styles.UpdateActions>
        {/* Not `disabled` while busy, which would take the keyboard away from the button just pressed. */}
        <Styles.UpdateRestart type="button" title={ready} aria-disabled={restarting} onClick={() => !restarting && onRestart()}>
          {t('update.restart')}
        </Styles.UpdateRestart>
        <Styles.UpdateDismiss type="button" title={t('update.later')} aria-label={t('update.later')} onClick={onDismiss}>
          ×
        </Styles.UpdateDismiss>
      </Styles.UpdateActions>
    </Styles.Update>
  )
}
