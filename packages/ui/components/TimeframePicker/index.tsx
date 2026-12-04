import type { Timeframe } from '../../../shared/types'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type TimeframePickerProps = {
  label: string
  value: Timeframe
  onChange: (timeframe: Timeframe) => void
}

const TIMEFRAMES: Timeframe[] = ['D', 'W', 'M']

export const TimeframePicker = ({ label, value, onChange }: TimeframePickerProps) => {
  const t = useT()
  return (
    <Styles.Group role="group" aria-label={label}>
      {TIMEFRAMES.map((option) => (
        <Styles.Option
          key={option}
          type="button"
          aria-pressed={option === value}
          $active={option === value}
          onClick={() => onChange(option)}
        >
          {t(`timeframe.${option}`)}
        </Styles.Option>
      ))}
    </Styles.Group>
  )
}
