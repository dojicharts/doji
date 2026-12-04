import type { MessageKey, Translate } from '../../../shared/i18n/translate'
import type { StateProblem } from '../../../shared/types'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from '../../styles'

type UnreadableStateProps = {
  problem: StateProblem
  busy: boolean
  failed: boolean
  onRepair: () => void
}

const REASONS: Record<StateProblem['kind'], (t: Translate, parts: string[]) => string> = {
  json: (t) => t('unreadable.reason.json'),
  lists: (t) => t('unreadable.reason.lists'),
  parts: (t, parts) => t('unreadable.reason.parts', { parts: parts.join(', ') }),
}

const START_OVER = {
  meanwhile: 'unreadable.startOver.meanwhile',
  button: 'unreadable.startOver.button',
  then: 'unreadable.startOver.then',
} as const

const CHOICES: Record<StateProblem['kind'], { meanwhile: MessageKey; button: MessageKey; then: MessageKey }> = {
  json: START_OVER,
  lists: START_OVER,
  parts: { meanwhile: 'unreadable.parts.meanwhile', button: 'unreadable.parts.button', then: 'unreadable.parts.then' },
}

export const UnreadableState = ({ problem, busy, failed, onRepair }: UnreadableStateProps) => {
  const t = useT()
  const { meanwhile, button, then } = CHOICES[problem.kind]
  return (
    <Styles.FullScreen>
      <Styles.ScrollingMessage>
        <Styles.MessageText role="alert">{t('unreadable.title')}</Styles.MessageText>
        <Styles.MessageText>{REASONS[problem.kind](t, problem.parts)}</Styles.MessageText>
        <Styles.MessageText>{t('unreadable.correct', { meanwhile: t(meanwhile) })}</Styles.MessageText>
        {/* Not `disabled`, which would take the keyboard away from the button just pressed. */}
        <Styles.ActionButton type="button" aria-disabled={busy} onClick={() => !busy && onRepair()}>
          {t(button)}
        </Styles.ActionButton>
        <Styles.MessageText>{t(then)}</Styles.MessageText>
        {failed && (
          <Styles.MessageText role="alert" $danger>
            {t('unreadable.failed')}
          </Styles.MessageText>
        )}
      </Styles.ScrollingMessage>
    </Styles.FullScreen>
  )
}
