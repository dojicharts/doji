import { type ChangeEvent, useCallback, useId, useRef, useState } from 'react'
import type { AppState } from '../../../shared/types'
import { type ConfigSummary, configSummaryText, readConfig, summaryOfConfig } from '../../domain/configFile'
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
  const [step, setStep] = useState<Step>(IDLE)
  const inputRef = useRef<HTMLInputElement>(null)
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
  }

  return (
    <>
      <Styles.MenuAction type="button" onClick={onExport}>
        Export settings
      </Styles.MenuAction>
      <Styles.MenuAction type="button" onClick={() => inputRef.current?.click()}>
        Import settings…
      </Styles.MenuAction>
      <Styles.HiddenInput
        ref={inputRef}
        type="file"
        accept="application/json,.json"
        aria-label="Settings file"
        onChange={handleFile}
      />
      {step.kind === 'invalid' && (
        <Styles.MenuNote role="alert" $danger>
          That file is not a doji settings file.
        </Styles.MenuNote>
      )}
      {step.kind === 'newer' && (
        <Styles.MenuNote role="alert" $danger>
          That file comes from a newer doji. Update doji to import it.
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
          <Styles.MenuNote id={questionId}>{`Your watchlists, lines, indicators and settings will be replaced with those in “${step.fileName}”.`}</Styles.MenuNote>
          <Styles.MenuNote id={fileId}>{`In the file: ${configSummaryText(summaryOfConfig(step.config))}`}</Styles.MenuNote>
          <Styles.MenuNote id={nowId}>{`In doji now: ${configSummaryText(now)}`}</Styles.MenuNote>
          {step.unread.length > 0 && (
            <Styles.MenuNote id={unreadId}>{`doji cannot read all of these parts of the file: ${step.unread.join(', ')}. Importing leaves out what it cannot read.`}</Styles.MenuNote>
          )}
          <Styles.ConfirmActions>
            <Styles.TextButton type="button" $danger onClick={handleConfirm}>
              Replace
            </Styles.TextButton>
            <Styles.TextButton type="button" onClick={() => setStep(IDLE)}>
              Cancel
            </Styles.TextButton>
          </Styles.ConfirmActions>
        </Styles.ConfirmBox>
      )}
      {step.kind === 'done' && <Styles.MenuNote role="status">Settings imported.</Styles.MenuNote>}
    </>
  )
}
