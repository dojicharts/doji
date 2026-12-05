import { PALETTE } from '../../../shared/limits'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type ColorPaletteProps = {
  value: string
  onPick: (color: string) => void
  nameOf: (color: string) => string
  otherLabel: string
}

const widen = (color: string): string => {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color)
  return (short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : color).toUpperCase()
}

export const ColorPalette = ({ value, onPick, nameOf, otherLabel }: ColorPaletteProps) => {
  const t = useT()
  const current = widen(value)
  return (
    <Styles.Palette role="group">
      {PALETTE.map((color) => (
        <Styles.Swatch key={color} type="button" aria-label={nameOf(color)} aria-pressed={current === color} $color={color} onClick={() => onPick(color)} />
      ))}
      <Styles.Free
        type="color"
        title={t('palette.otherColor')}
        aria-label={otherLabel}
        value={current}
        $active={!PALETTE.includes(current)}
        onChange={(event) => onPick(event.target.value.toUpperCase())}
      />
    </Styles.Palette>
  )
}
