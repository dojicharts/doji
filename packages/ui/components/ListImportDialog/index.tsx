import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from 'react'
import { useT } from '../../i18n/LanguageContext'
import { focusedBefore, keepTabInside } from '../../domain/dialogFocus'
import type { ImportProgress } from '../../hooks/useListImport'
import * as Styles from './styles'

type ListImportDialogProps = { progress: ImportProgress; onClose: () => void }

const Summary = ({ progress }: { progress: Extract<ImportProgress, { status: 'done' }> }) => {
  const t = useT()
  if (progress.added === 0) return <Styles.Text>{t('listImport.none')}</Styles.Text>

  return <Styles.Text>{t.plural('listImport.imported', progress.added, { name: progress.name })}</Styles.Text>
}

export const ListImportDialog = ({ progress, onClose }: ListImportDialogProps) => {
  const t = useT()
  const working = progress.status === 'checking'
  const dialogRef = useRef<HTMLDivElement>(null)
  const [opener] = useState(focusedBefore)

  const holdFocus = (event: ReactKeyboardEvent) => {
    if (event.key === 'Tab' && working) event.preventDefault()
    keepTabInside(event, dialogRef.current)
  }

  useEffect(() => () => opener?.focus(), [opener])

  useEffect(() => {
    if (working) dialogRef.current?.focus()
  }, [working])

  useEffect(() => {
    if (working) return undefined
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [working, onClose])

  if (progress.status === 'checking') {
    return (
      <Styles.Backdrop>
        <Styles.Dialog ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('listImport.dialog')} onKeyDown={holdFocus}>
          <Styles.Title>{t('listImport.title', { name: progress.name })}</Styles.Title>
          <Styles.Text role="status">{t('listImport.checking', { done: progress.done, total: progress.total })}</Styles.Text>
          <Styles.Track role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
            <Styles.Fill $share={progress.total > 0 ? progress.done / progress.total : 0} />
          </Styles.Track>
        </Styles.Dialog>
      </Styles.Backdrop>
    )
  }

  return (
    <Styles.Backdrop>
      <Styles.Dialog ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('listImport.dialog')} onKeyDown={holdFocus}>
        <Styles.Title>{t('listImport.title', { name: progress.name })}</Styles.Title>
        {progress.status === 'failed' && <Styles.Text role="alert">{t('listImport.failed')}</Styles.Text>}
        {progress.status === 'done' && <Summary progress={progress} />}
        {progress.status === 'done' && progress.notFound.length > 0 && (
          <Styles.Missing>
            <Styles.MissingTitle>{t('listImport.notFound', { count: progress.notFound.length })}</Styles.MissingTitle>
            <Styles.MissingList>{progress.notFound.join(', ')}</Styles.MissingList>
          </Styles.Missing>
        )}
        <Styles.Footer>
          <Styles.Button type="button" autoFocus onClick={onClose}>
            {t('listImport.close')}
          </Styles.Button>
        </Styles.Footer>
      </Styles.Dialog>
    </Styles.Backdrop>
  )
}
