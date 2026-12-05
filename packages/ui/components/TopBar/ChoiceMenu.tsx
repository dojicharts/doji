import type { ReactNode, Ref } from 'react'
import { moveInMenu } from './menuKeys'
import * as Styles from './styles'

export type Choice<T extends string> = { value: T; label: string; adornment: ReactNode }

type ChoiceMenuProps<T extends string> = {
  label: string
  options: Choice<T>[]
  value: T
  onPick: (value: T) => void
  onClose: () => void
  panelRef: Ref<HTMLDivElement>
  right?: boolean
}

export const ChoiceMenu = <T extends string>({ label, options, value, onPick, onClose, panelRef, right }: ChoiceMenuProps<T>) => (
  <Styles.Menu
    ref={panelRef}
    $right={right}
    $width={200}
    role="menu"
    aria-label={label}
    onKeyDown={(event) => {
      if (event.key !== 'Escape') return moveInMenu(event, event.currentTarget)
      event.stopPropagation()
      onClose()
    }}
  >
    {options.map((option) => (
      <Styles.ChoiceOption key={option.value} type="button" role="menuitemradio" aria-checked={option.value === value} onClick={() => onPick(option.value)}>
        {option.adornment}
        {option.label}
      </Styles.ChoiceOption>
    ))}
  </Styles.Menu>
)
