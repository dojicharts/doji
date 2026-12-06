import { type FormEvent, useEffect, useState } from 'react'
import type { MessageKey } from '../../../shared/i18n/translate'
import { type TelegramApi, type TelegramStatus, isApiError } from '../../api/client'
import { useDoji } from '../../api/DojiContext'
import { useT } from '../../i18n/LanguageContext'
import { ActionButton, SecondaryButton } from '../../styles'
import { SettingRow } from '../SettingsDialog/SettingRow'
import * as Styles from './styles'
import { useKeyboardHome } from './useKeyboardHome'

type TelegramPanelProps = { api?: TelegramApi }

type Note = { text: MessageKey; problem: boolean } | null

const PROBLEMS: Record<string, MessageKey> = {
  invalid_token: 'telegram.problem.invalidToken',
  no_message: 'telegram.problem.noMessage',
  not_linked: 'telegram.problem.notLinked',
  not_connected: 'telegram.problem.notConnected',
}

const problemOf = (error: unknown): MessageKey => (isApiError(error) && PROBLEMS[error.code]) || 'telegram.problem.unreached'

export const TelegramPanel = ({ api: given }: TelegramPanelProps) => {
  const t = useT()
  const doji = useDoji()
  const api = given ?? doji.telegram
  const [status, setStatus] = useState<TelegramStatus | null>(null)
  const [token, setToken] = useState('')
  const [note, setNote] = useState<Note>(null)
  const [busy, setBusy] = useState(false)
  const { part, asHome, note: keepKeyboard } = useKeyboardHome(status)

  useEffect(() => {
    let active = true
    api
      .status()
      .then((loaded) => {
        if (active) setStatus(loaded)
      })
      .catch(() => {
        if (active) setStatus({ connected: false, bot: null, linked: false })
      })
    return () => {
      active = false
    }
  }, [api])

  const run = async (work: () => Promise<TelegramStatus | null>, done: MessageKey | null = null) => {
    setBusy(true)
    setNote(null)
    try {
      const next = await work()
      if (next) {
        keepKeyboard()
        setStatus(next)
      }
      if (done) setNote({ text: done, problem: false })
    } catch (error) {
      setNote({ text: problemOf(error), problem: true })
    } finally {
      setBusy(false)
    }
  }

  const handleConnect = (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    run(async () => {
      const next = await api.connect(token)
      setToken('')
      return next
    })
  }

  const disconnect = () => run(() => api.disconnect())

  if (!status) return null

  return (
    <SettingRow
      ref={part}
      name={t('telegram.title')}
      status={
        status.linked ? t('settings.status.connected') : status.connected ? t('settings.status.notLinked') : t('settings.status.notConnected')
      }
      on={status.linked}
      help={t('telegram.offer')}
    >
      {!status.connected && (
        <Styles.RowForm onSubmit={handleConnect}>
          <Styles.TokenInput
            ref={asHome}
            type="password"
            aria-label={t('telegram.token')}
            placeholder={t('telegram.token')}
            autoComplete="off"
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
          <ActionButton $compact type="submit" disabled={token.trim() === ''} aria-disabled={busy}>
            {t('telegram.connect')}
          </ActionButton>
        </Styles.RowForm>
      )}
      {status.connected && !status.linked && (
        <>
          <Styles.RowActions>
            <ActionButton $compact ref={asHome} type="button" aria-disabled={busy} onClick={() => !busy && run(() => api.link())}>
              {t('telegram.link')}
            </ActionButton>
            <Styles.TextButton type="button" $danger aria-disabled={busy} onClick={() => !busy && disconnect()}>
              {t('telegram.disconnect')}
            </Styles.TextButton>
          </Styles.RowActions>
          <Styles.MenuNote>{t('telegram.connected', { bot: status.bot ?? '' })}</Styles.MenuNote>
        </>
      )}
      {status.linked && (
        <>
          <Styles.RowActions>
            <SecondaryButton
              $compact
              ref={asHome}
              type="button"
              aria-disabled={busy}
              onClick={() =>
                !busy &&
                run(async () => {
                  await api.test()
                  return null
                }, 'telegram.testSent')
              }
            >
              {t('telegram.test')}
            </SecondaryButton>
            <Styles.TextButton type="button" $danger aria-disabled={busy} onClick={() => !busy && disconnect()}>
              {t('telegram.disconnect')}
            </Styles.TextButton>
          </Styles.RowActions>
          <Styles.MenuNote>{t('telegram.linked', { bot: status.bot ?? '' })}</Styles.MenuNote>
        </>
      )}
      {note && (
        <Styles.MenuNote role={note.problem ? 'alert' : 'status'} $danger={note.problem}>
          {t(note.text)}
        </Styles.MenuNote>
      )}
    </SettingRow>
  )
}
