import { type FormEvent, useState } from 'react'
import type { ScaleMode } from '../../shared/types'
import type { MessageKey } from '../../shared/i18n/translate'
import { useT } from '../i18n/LanguageContext'
import { RANGE_KEYS, type RangeKey } from './rangeButtons'
import * as Styles from './styles'

type RangeBarProps = {
  onRange: (key: RangeKey) => void
  onGoTo: (date: string) => void
  scale?: ScaleMode
  onScale?: (scale: ScaleMode) => void
}

const SCALE_TOGGLES: { mode: ScaleMode; face: string; name: MessageKey }[] = [
  { mode: 'percent', face: '%', name: 'range.scale.percent' },
  { mode: 'log', face: 'log', name: 'range.scale.log' },
]

const DATE = /^\d{4}-\d{2}-\d{2}$/

export const RangeBar = ({ onRange, onGoTo, scale = 'normal', onScale }: RangeBarProps) => {
  const t = useT()
  const [date, setDate] = useState('')

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (DATE.test(date)) onGoTo(date)
  }

  return (
    <Styles.RangeBar>
      <Styles.RangeSpans>
      {RANGE_KEYS.map((key) => {
        const name = t('range.show', { name: t(`range.name.${key}`) })
        return (
          <Styles.RangeButton key={key} type="button" aria-label={name} title={name} onClick={() => onRange(key)}>
            {t(`range.label.${key}`)}
          </Styles.RangeButton>
        )
      })}
      <Styles.RangeDivider />
      <Styles.GoTo onSubmit={handleSubmit}>
        <Styles.GoToField type="date" aria-label={t('range.goTo')} title={t('range.goTo')} value={date} onChange={(event) => setDate(event.target.value)} />
        <button type="submit" hidden aria-hidden="true" />
      </Styles.GoTo>
      </Styles.RangeSpans>
      {onScale && (
        <Styles.ScaleToggles>
          {SCALE_TOGGLES.map(({ mode, face, name }) => (
            <Styles.RangeButton
              key={mode}
              type="button"
              aria-label={t(name)}
              title={t(name)}
              aria-pressed={scale === mode}
              onClick={() => onScale(scale === mode ? 'normal' : mode)}
            >
              {face}
            </Styles.RangeButton>
          ))}
        </Styles.ScaleToggles>
      )}
    </Styles.RangeBar>
  )
}
