import { type FormEvent, useEffect, useState } from 'react'
import { BACKUP_SOURCES, type BackupSourceId, type BackupStatus } from '../../../shared/backupSources'
import { type BackupApi, isApiError } from '../../api/client'
import { useDoji } from '../../api/DojiContext'
import * as Styles from './styles'
import { useKeyboardHome } from './useKeyboardHome'

type BackupPanelProps = { api?: BackupApi }

type SourceProps = { api: BackupApi; source: BackupStatus['sources'][number] }

type Texts = { offer: string; set: string; invalid: string }

const TEXTS: Record<BackupSourceId, Texts> = {
  twelveData: {
    offer: 'If Yahoo stops answering, doji can take daily prices of US stocks, crypto and forex from Twelve Data. Paste a free key from twelvedata.com.',
    set: 'Twelve Data steps in when Yahoo fails three times in a row.',
    invalid: 'That does not look like a Twelve Data key.',
  },
  alphaVantage: {
    offer: 'If Yahoo fails and Twelve Data cannot answer, Alpha Vantage gives recent daily prices of US stocks and forex (the last 100 days) and crypto (about a year), up to 25 requests a day. Paste a free key from alphavantage.co.',
    set: 'Alpha Vantage steps in when Yahoo fails and Twelve Data cannot answer.',
    invalid: 'That does not look like an Alpha Vantage key.',
  },
  finnhub: {
    offer: 'When Yahoo fails, Finnhub gives the last price of US stocks for your lists. It gives no chart history and fires no alerts. Paste a free key from finnhub.io.',
    set: 'Finnhub gives the last price of US stocks when Yahoo fails three times in a row.',
    invalid: 'That does not look like a Finnhub key.',
  },
}

const NONE_SET: BackupStatus = { sources: BACKUP_SOURCES.map((source) => ({ ...source, configured: false })) }

const BackupSourceForm = ({ api, source: { id, name, configured: saved } }: SourceProps) => {
  const [configured, setConfigured] = useState(saved)
  const [key, setKey] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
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
      setProblem(isApiError(error) && error.code === 'invalid_key' ? TEXTS[id].invalid : 'Could not save the key. Try again.')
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
          <Styles.MenuNote>{TEXTS[id].set}</Styles.MenuNote>
          <Styles.LineButton ref={asHome} type="button" $danger aria-disabled={busy} onClick={() => !busy && run(() => api.remove(id))}>
            Remove {name} key
          </Styles.LineButton>
        </Styles.TelegramForm>
      ) : (
        <Styles.TelegramForm onSubmit={handleSave}>
          <Styles.MenuNote>{TEXTS[id].offer}</Styles.MenuNote>
          <Styles.TokenInput
            ref={asHome}
            type="password"
            aria-label={`${name} key`}
            placeholder={`${name} key`}
            autoComplete="off"
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
          <Styles.TextButton type="submit" disabled={key.trim() === ''} aria-disabled={busy}>
            Save {name} key
          </Styles.TextButton>
        </Styles.TelegramForm>
      )}
      {problem && (
        <Styles.MenuNote role="alert" $danger>
          {problem}
        </Styles.MenuNote>
      )}
    </Styles.PanelPart>
  )
}

export const BackupPanel = ({ api: given }: BackupPanelProps) => {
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
      <Styles.MenuSection>Backup data</Styles.MenuSection>
      {status.sources.map((source) => (
        <BackupSourceForm key={source.id} api={api} source={source} />
      ))}
    </>
  )
}
