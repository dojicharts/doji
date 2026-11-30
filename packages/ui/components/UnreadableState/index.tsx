import type { StateProblem } from '../../../shared/types'
import * as Styles from '../../styles'

type UnreadableStateProps = {
  problem: StateProblem
  busy: boolean
  failed: boolean
  onRepair: () => void
}

const REASONS: Record<StateProblem['kind'], (parts: string[]) => string> = {
  json: () => 'state.json is not valid JSON.',
  lists: () => 'There is no watchlist doji can read in state.json.',
  parts: (parts) => `doji cannot read all of these parts of state.json: ${parts.join(', ')}.`,
}

const KEPT = 'The file is kept first as a copy, state.json.bak-….'

// With nothing to read, there is nothing of the file to open with, and a copy in Drive takes its place unasked.
const START_OVER = {
  meanwhile: 'Until then, nothing is saved or uploaded; if Google Drive has a readable copy, doji restores it and keeps a copy of this file first.',
  button: 'Start over',
  then: `${KEPT} doji then uses the copy in Google Drive, or the default settings.`,
}

const CHOICES: Record<StateProblem['kind'], { meanwhile: string; button: string; then: string }> = {
  json: START_OVER,
  lists: START_OVER,
  parts: { meanwhile: 'Until then, nothing is saved or synced.', button: 'Open without what it cannot read', then: KEPT },
}

export const UnreadableState = ({ problem, busy, failed, onRepair }: UnreadableStateProps) => {
  const { meanwhile, button, then } = CHOICES[problem.kind]
  return (
    <Styles.FullScreen>
      <Styles.ScrollingMessage>
        <Styles.MessageText role="alert">doji cannot read its settings, so it has changed nothing.</Styles.MessageText>
        <Styles.MessageText>{REASONS[problem.kind](problem.parts)}</Styles.MessageText>
        <Styles.MessageText>{`Correct the file and doji opens by itself. ${meanwhile}`}</Styles.MessageText>
        {/* Not `disabled`, which would take the keyboard away from the button just pressed. */}
        <Styles.ActionButton type="button" aria-disabled={busy} onClick={() => !busy && onRepair()}>
          {button}
        </Styles.ActionButton>
        <Styles.MessageText>{then}</Styles.MessageText>
        {failed && (
          <Styles.MessageText role="alert" $danger>
            That did not work, and nothing was changed. Try again.
          </Styles.MessageText>
        )}
      </Styles.ScrollingMessage>
    </Styles.FullScreen>
  )
}
