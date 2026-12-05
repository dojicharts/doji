import { type FormEvent, useEffect, useState } from 'react'
import type { MessageKey } from '../../../shared/i18n/translate'
import { BACKUP_SOURCES, type BackupSourceId, type BackupStatus } from '../../../shared/backupSources'
import { type BackupApi, isApiError } from '../../api/client'
import { useDoji } from '../../api/DojiContext'
import { useT } from '../../i18n/LanguageContext'
import { ActionButton } from '../../styles'
import * as Styles from './styles'
import { useKeyboardHome } from './useKeyboardHome'

type BackupPanelProps = { api?: BackupApi }

type SourceProps = { api: BackupApi; source: BackupStatus['sources'][number] }

type Texts = { offer: MessageKey; set: MessageKey; invalid: MessageKey }

const TEXTS: Record<BackupSourceId, Texts> = {
  twelveData: { offer: 'backup.twelveData.offer', set: 'backup.twelveData.set', invalid: 'backup.twelveData.invalid' },
  alphaVantage: { offer: 'backup.alphaVantage.offer', set: 'backup.alphaVantage.set', invalid: 'backup.alphaVantage.invalid' },
  finnhub: { offer: 'backup.finnhub.offer', set: 'backup.finnhub.set', invalid: 'backup.finnhub.invalid' },
}

const NONE_SET: BackupStatus = { sources: BACKUP_SOURCES.map((source) => ({ ...source, configured: false })) }

const BackupSourceForm = ({ api, source: { id, name, configured: saved } }: SourceProps) => {
  const t = useT()
  const [configured, setConfigured] = useState(saved)
  const [key, setKey] = useState('')
  const [problem, setProblem] = useState<MessageKey | null>(null)
  const [busy, setBusy] = useState(false)
  const { part, asHome, note } = useKeyboardHome(configured)

  const run = async (work: () => Promise<BackupStatus>) => {
    setBusy(true)
    setProblem(null)
    try {
      const status = await work()
      // Only its own part: the answer to another source's change may arrive later than this one.
      note()
      setConfigured(status.sources.some((source) => source.id === id && source.configured))
      setKey('')
    } catch (error) {
      setProblem(isApiError(error) && error.code === 'invalid_key' ? TEXTS[id].invalid : 'backup.saveFailed')
    } finally {
      setBusy(false)
    }
  }

  const handleSave = (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    run(() => api.save(id, key))
  }

  return (
    <Styles.PanelPart ref={part}>
      {configured ? (
        // Laid out as the offer is, so that the texts of both line up.
        <Styles.TelegramForm as="div">
          <Styles.MenuNote>{t(TEXTS[id].set)}</Styles.MenuNote>
          <Styles.LineButton ref={asHome} type="button" $danger aria-disabled={busy} onClick={() => !busy && run(() => api.remove(id))}>
            {t('backup.remove', { name })}
          </Styles.LineButton>
        </Styles.TelegramForm>
      ) : (
        <Styles.TelegramForm onSubmit={handleSave}>
          <Styles.MenuNote>{t(TEXTS[id].offer)}</Styles.MenuNote>
          <Styles.TokenInput
            ref={asHome}
            type="password"
            aria-label={t('backup.key', { name })}
            placeholder={t('backup.key', { name })}
            autoComplete="off"
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
          <ActionButton $compact type="submit" disabled={key.trim() === ''} aria-disabled={busy}>
            {t('backup.save', { name })}
          </ActionButton>
        </Styles.TelegramForm>
      )}
      {problem && (
        <Styles.MenuNote role="alert" $danger>
          {t(problem)}
        </Styles.MenuNote>
      )}
    </Styles.PanelPart>
  )
}

export const BackupPanel = ({ api: given }: BackupPanelProps) => {
  const t = useT()
  const doji = useDoji()
  const api = given ?? doji.backup
  const [status, setStatus] = useState<BackupStatus | null>(null)

  useEffect(() => {
    let active = true
    api
      .status()
      .then((loaded) => {
        if (active) setStatus(loaded)
      })
      .catch(() => {
        if (active) setStatus(NONE_SET)
      })
    return () => {
      active = false
    }
  }, [api])

  if (!status) return null

  return (
    <>
      <Styles.MenuSection>{t('backup.title')}</Styles.MenuSection>
      {status.sources.map((source) => (
        <BackupSourceForm key={source.id} api={api} source={source} />
      ))}
    </>
  )
}
