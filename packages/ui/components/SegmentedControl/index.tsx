import { type ReactNode, useId } from 'react'
import * as Styles from './styles'

export type SegmentedOption<T extends string> = { value: T; label: string; face?: ReactNode }

type SegmentedControlProps<T extends string> = {
  label: string
  value: T
  options: SegmentedOption<T>[]
  onChange: (value: T) => void
}

export const SegmentedControl = <T extends string>({ label, value, options, onChange }: SegmentedControlProps<T>) => {
  const name = useId()
  return (
    <Styles.Group role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <Styles.Segment key={option.value} title={option.label}>
          <Styles.Choice
            type="radio"
            name={name}
            aria-label={option.label}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          <Styles.Face aria-hidden="true">{option.face ?? option.label}</Styles.Face>
        </Styles.Segment>
      ))}
    </Styles.Group>
  )
}
