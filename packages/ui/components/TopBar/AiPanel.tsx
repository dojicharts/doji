import { useEffect, useState } from 'react'
import type { MessageKey } from '../../../shared/i18n/translate'
import { useDoji } from '../../api/DojiContext'
import { AI_APPS, type AiApp, type AiSetup, aiSetups } from '../../domain/aiSetup'
import { useT } from '../../i18n/LanguageContext'
import { SecondaryButton } from '../../styles'
import * as Styles from './styles'

type Setup = AiSetup & { temporary: boolean }

// The names of the products are not translated.
const NAMES: Record<Exclude<AiApp, 'other'>, string> = {
  claudeCode: 'Claude Code',
  claudeDesktop: 'Claude Desktop',
  codex: 'Codex / ChatGPT',
  copilot: 'GitHub Copilot CLI',
}

const WHERE: Record<AiApp, MessageKey> = {
  claudeCode: 'ai.where.claudeCode',
  claudeDesktop: 'ai.where.claudeDesktop',
  codex: 'ai.where.codex',
  copilot: 'ai.where.copilot',
  other: 'ai.where.anyApp',
}

type Copy = 'copied' | 'failed' | null

export const AiPanel = () => {
  const t = useT()
  const { desktop } = useDoji()
  const [setup, setSetup] = useState<Setup | 'unread' | null>(null)
  const [app, setApp] = useState<AiApp>('claudeCode')
  const [copy, setCopy] = useState<Copy>(null)

  useEffect(() => {
    if (!desktop?.aiSetup) return
    let current = true
    desktop.aiSetup().then(
      (known) => {
        if (current) setSetup(known)
      },
      () => {
        if (current) setSetup('unread')
      },
    )
    return () => {
      current = false
    }
  }, [desktop])

  if (!desktop?.aiSetup) return null

  const text = setup && setup !== 'unread' ? aiSetups(setup).find((one) => one.app === app)?.text : undefined
  // A copy that macOS runs from a folder that changes has no path worth pasting: it only gets the notice.
  const temporary = typeof setup === 'object' && setup?.temporary === true

  const choose = (chosen: AiApp): void => {
    setApp(chosen)
    setCopy(null)
  }

  const copyText = (): void => {
    if (text === undefined) return
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
    if (!clipboard) {
      setCopy('failed')
      return
    }
    clipboard.writeText(text).then(
      () => setCopy('copied'),
      () => setCopy('failed'),
    )
  }

  return (
    <Styles.PanelPart>
      <Styles.MenuSection>{t('ai.title')}</Styles.MenuSection>
      <Styles.MenuNote>{t('ai.offer')}</Styles.MenuNote>
      {setup === 'unread' && (
        <Styles.MenuNote role="alert" $danger>
          {t('ai.unread')}
        </Styles.MenuNote>
      )}
      {temporary && (
        <>
          <Styles.MenuNote role="alert" $danger>
            {t('ai.temporary')}
          </Styles.MenuNote>
          <Styles.MenuNote>{t('ai.limits')}</Styles.MenuNote>
        </>
      )}
      {text !== undefined && !temporary && (
        <>
          {AI_APPS.map((option) => (
            <Styles.MenuRow key={option}>
              <input type="radio" name="ai-app" checked={app === option} onChange={() => choose(option)} />
              <Styles.RowLabel>{option === 'other' ? t('ai.otherApps') : NAMES[option]}</Styles.RowLabel>
            </Styles.MenuRow>
          ))}
          <Styles.MenuNote>{t(WHERE[app])}</Styles.MenuNote>
          <Styles.CodeBox>{text}</Styles.CodeBox>
          <Styles.WrappingActions>
            <SecondaryButton $compact type="button" onClick={copyText}>
              {t('ai.copy')}
            </SecondaryButton>
          </Styles.WrappingActions>
          {copy === 'copied' && <Styles.MenuNote role="status">{t('ai.copied')}</Styles.MenuNote>}
          {copy === 'failed' && (
            <Styles.MenuNote role="alert" $danger>
              {t('ai.copyFailed')}
            </Styles.MenuNote>
          )}
          <Styles.MenuNote>{t('ai.limits')}</Styles.MenuNote>
        </>
      )}
    </Styles.PanelPart>
  )
}
