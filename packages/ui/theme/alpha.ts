const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i

export const withAlpha = (colour: string, alpha: number): string => {
  const match = HEX.exec(colour)
  if (!match) return colour
  const [red, green, blue] = match.slice(1).map((pair) => Number.parseInt(pair, 16))
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

const LIGHT_TEXT = '#FFFFFF'
const DARK_TEXT = '#0E0D0C'
const BRIGHT = 0.6

export const textOn = (colour: string): string => {
  const match = HEX.exec(colour)
  if (!match) return LIGHT_TEXT
  const [red, green, blue] = match.slice(1).map((pair) => Number.parseInt(pair, 16))
  return (0.299 * red + 0.587 * green + 0.114 * blue) / 255 > BRIGHT ? DARK_TEXT : LIGHT_TEXT
}

const luminanceOf = (colour: string): number | null => {
  const match = HEX.exec(colour)
  if (!match) return null
  const [red, green, blue] = match.slice(1).map((pair) => {
    const value = Number.parseInt(pair, 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

const contrast = (first: number, second: number): number => (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)

const DARK_LUMINANCE = luminanceOf(DARK_TEXT) ?? 0

// The one of the two texts with more contrast, as WCAG measures it: for small text that textOn can leave hard to read.
export const readableTextOn = (colour: string): string => {
  const luminance = luminanceOf(colour)
  if (luminance === null) return LIGHT_TEXT
  return contrast(luminance, DARK_LUMINANCE) > contrast(luminance, 1) ? DARK_TEXT : LIGHT_TEXT
}
