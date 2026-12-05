import type { MessageKey } from '../../shared/i18n/translate'
import { type ThemeUi, themeUi } from '../../shared/themeUi'
import type { ThemeName } from '../../shared/types'

export type Theme = {
  name: ThemeName
  ui: ThemeUi
  chart: {
    bg: string
    text: string
    grid: string
    border: string
    crosshair: string
    crosshairLabel: string
    up: string
    down: string
    volumeUp: string
    volumeDown: string
    rsi: string
    rsiMa: string
    rsiBand: string
    rsiLevel: string
    line: string
    volumeMa: string
    bandBasis: string
    band: string
    macd: string
    macdSignal: string
    levels: string
  }
}

// The chart shares these colours with the interface of the light theme, and further down with that of doji's own.
const { accent: ACCENT, up: UP, down: DOWN, textMuted: MUTED } = themeUi.light

const shared = {
  up: UP,
  down: DOWN,
  rsi: '#7E57C2',
  rsiMa: '#FDD835',
  rsiBand: 'rgba(126, 87, 194, 0.1)',
  rsiLevel: MUTED,
  line: ACCENT,
  volumeMa: '#FF9800',
  bandBasis: '#FF6D00',
  band: '#2196F3',
  macd: ACCENT,
  macdSignal: '#FF6D00',
  levels: '#FFFFFF',
}

const { accent: DOJI_VIOLET, up: DOJI_UP, down: DOJI_DOWN, preMarket: DOJI_GOLD } = themeUi.doji

export const themes: Record<ThemeName, Theme> = {
  doji: {
    name: 'doji',
    ui: themeUi.doji,
    chart: {
      bg: '#151412',
      text: '#B5AFA4',
      grid: 'rgba(60, 56, 50, 0.45)',
      border: '#2E2B27',
      crosshair: '#9A9488',
      crosshairLabel: '#3A3631',
      up: DOJI_UP,
      down: DOJI_DOWN,
      volumeUp: 'rgba(236, 231, 222, 0.32)',
      volumeDown: 'rgba(236, 231, 222, 0.32)',
      rsi: '#A08AFF',
      rsiMa: '#F2C14E',
      rsiBand: 'rgba(124, 92, 255, 0.08)',
      rsiLevel: '#8F897E',
      line: DOJI_VIOLET,
      volumeMa: DOJI_GOLD,
      bandBasis: DOJI_GOLD,
      band: '#6EC1E4',
      macd: DOJI_VIOLET,
      macdSignal: DOJI_GOLD,
      levels: '#FFFFFF',
    },
  },
  midnight: {
    name: 'midnight',
    ui: themeUi.midnight,
    chart: {
      ...shared,
      volumeUp: 'rgba(255, 255, 255, 0.5)',
      volumeDown: 'rgba(255, 255, 255, 0.5)',
      bg: '#131722',
      text: '#B2B5BE',
      grid: 'rgba(42, 46, 57, 0.6)',
      border: '#2A2E39',
      crosshair: '#9598A1',
      crosshairLabel: '#363A45',
    },
  },
  light: {
    name: 'light',
    ui: themeUi.light,
    chart: {
      ...shared,
      volumeUp: 'rgba(19, 23, 34, 0.5)',
      volumeDown: 'rgba(19, 23, 34, 0.5)',
      bg: '#FFFFFF',
      text: '#131722',
      grid: 'rgba(42, 46, 57, 0.06)',
      border: '#E0E3EB',
      crosshair: '#9598A1',
      crosshairLabel: '#131722',
      levels: '#131722',
    },
  },
}

export const THEME_OPTIONS: { name: ThemeName; label: MessageKey }[] = [
  { name: 'doji', label: 'theme.doji' },
  { name: 'midnight', label: 'theme.midnight' },
  { name: 'light', label: 'theme.light' },
]

export const SPACE = { half: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const

export const TYPE = {
  caption: { size: 11, weight: 600 },
  small: { size: 12, weight: 400 },
  body: { size: 13, weight: 400 },
  label: { size: 14, weight: 400 },
} as const

export const STRONG = 600

export const RADIUS = { sm: 4, md: 6, pill: 999 } as const

export const font = (step: keyof typeof TYPE): string => `font-size: ${TYPE[step].size}px; font-weight: ${TYPE[step].weight};`
