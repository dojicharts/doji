import { type ChangeEvent, useCallback, useId, useRef, useState } from 'react'
import type { AppState } from '../../../shared/types'
import { type ConfigSummary, configSummaryText, readConfig, summaryOfConfig } from '../../domain/configFile'
import { useT } from '../../i18n/LanguageContext'
import { SecondaryButton } from '../../styles'
import * as Styles from './styles'

type ConfigPanelProps = {
  onExport: () => void
  onImport: (config: AppState) => void
  now: ConfigSummary
}

type Step =
  | { kind: 'idle' }
  | { kind: 'invalid' }
  | { kind: 'newer' }
  | { kind: 'confirm'; config: AppState; fileName: string; unread: string[]; chosen: number }
  | { kind: 'done' }

const IDLE: Step = { kind: 'idle' }

const readText = (file: File): Promise<string> => file.text().catch(() => '')

export const ConfigPanel = ({ onExport, onImport, now }: ConfigPanelProps) => {
  const t = useT()
  const [step, setStep] = useState<Step>(IDLE)
  const inputRef = useRef<HTMLInputElement>(null)
  const importRef = useRef<HTMLButtonElement>(null)
  const chosen = useRef(0)
  const questionId = useId()
  const fileId = useId()
  const nowId = useId()
  const unreadId = useId()

  // Settings scrolls, so the question can show up out of sight: it takes the focus, and a screen reader reads it whole.
  // Each file chosen remounts it, so the new one is told too.
  const reveal = useCallback((box: HTMLDivElement | null) => {
    box?.focus({ preventScroll: true })
    box?.scrollIntoView?.({ block: 'nearest' })
  }, [])

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const read = readConfig(await readText(file))
    chosen.current += 1
    setStep(
      read.kind === 'config'
        ? { kind: 'confirm', config: read.config, fileName: file.name, unread: read.unread, chosen: chosen.current }
        : { kind: read.kind },
    )
  }

  const handleConfirm = () => {
    if (step.kind !== 'confirm') return
    onImport(step.config)
    setStep({ kind: 'done' })
    importRef.current?.focus()
  }

  const handleCancel = () => {
    setStep(IDLE)
    importRef.current?.focus()
  }

  return (
    <>
      <Styles.WrappingActions>
        <SecondaryButton $compact type="button" onClick={onExport}>
          {t('config.export')}
        </SecondaryButton>
        <SecondaryButton $compact ref={importRef} type="button" onClick={() => inputRef.current?.click()}>
          {t('config.import')}
        </SecondaryButton>
      </Styles.WrappingActions>
      <Styles.HiddenInput
        ref={inputRef}
        type="file"
        accept="application/json,.json"
        aria-label={t('config.file')}
        tabIndex={-1}
        onChange={handleFile}
      />
      {step.kind === 'invalid' && (
        <Styles.MenuNote role="alert" $danger>
          {t('config.invalid')}
        </Styles.MenuNote>
      )}
      {step.kind === 'newer' && (
        <Styles.MenuNote role="alert" $danger>
          {t('config.newer')}
        </Styles.MenuNote>
      )}
      {step.kind === 'confirm' && (
        <Styles.ConfirmBox
          key={step.chosen}
          ref={reveal}
          tabIndex={-1}
          role="group"
          aria-labelledby={questionId}
          aria-describedby={`${fileId} ${nowId}${step.unread.length > 0 ? ` ${unreadId}` : ''}`}
        >
          <Styles.MenuNote id={questionId}>{t('config.confirm', { file: step.fileName })}</Styles.MenuNote>
          <Styles.MenuNote id={fileId}>{t('config.inFile', { summary: configSummaryText(t, summaryOfConfig(step.config)) })}</Styles.MenuNote>
          <Styles.MenuNote id={nowId}>{t('config.inDoji', { summary: configSummaryText(t, now) })}</Styles.MenuNote>
          {step.unread.length > 0 && (
            <Styles.MenuNote id={unreadId}>{t('config.unread', { parts: step.unread.join(', ') })}</Styles.MenuNote>
          )}
          <Styles.WrappingActions>
            <Styles.TextButton type="button" $danger onClick={handleConfirm}>
              {t('config.replace')}
            </Styles.TextButton>
            <SecondaryButton $compact type="button" onClick={handleCancel}>
              {t('config.cancel')}
            </SecondaryButton>
          </Styles.WrappingActions>
        </Styles.ConfirmBox>
      )}
      {step.kind === 'done' && <Styles.MenuNote role="status">{t('config.imported')}</Styles.MenuNote>}
    </>
  )
}
