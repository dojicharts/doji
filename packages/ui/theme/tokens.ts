import type { MessageKey } from '../../shared/i18n/translate'
import { PALETTES } from '../../shared/palettes'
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

const fromPalette = (ui: ThemeUi, chart: Omit<Theme['chart'], 'up' | 'down' | 'line' | 'macd'>): Theme['chart'] => ({
  ...chart,
  up: ui.up,
  down: ui.down,
  line: ui.accent,
  macd: ui.accent,
})

const { dracula, catppuccin, oneDarkPro, tokyoNight, gruvbox, nord, solarized } = PALETTES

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
  dracula: {
    name: 'dracula',
    ui: themeUi.dracula,
    chart: fromPalette(themeUi.dracula, {
      bg: dracula.background,
      text: 'rgba(248, 248, 242, 0.65)',
      grid: 'rgba(68, 71, 90, 0.5)',
      border: dracula.selection,
      crosshair: dracula.comment,
      crosshairLabel: dracula.selection,
      volumeUp: 'rgba(248, 248, 242, 0.3)',
      volumeDown: 'rgba(248, 248, 242, 0.3)',
      rsi: dracula.pink,
      rsiMa: dracula.yellow,
      rsiBand: 'rgba(255, 121, 198, 0.08)',
      rsiLevel: dracula.comment,
      volumeMa: dracula.orange,
      bandBasis: dracula.orange,
      macdSignal: dracula.orange,
      band: dracula.cyan,
      levels: dracula.foreground,
    }),
  },
  catppuccin: {
    name: 'catppuccin',
    ui: themeUi.catppuccin,
    chart: fromPalette(themeUi.catppuccin, {
      bg: catppuccin.base,
      text: catppuccin.subtext0,
      grid: 'rgba(49, 50, 68, 0.6)',
      border: catppuccin.surface0,
      crosshair: catppuccin.overlay1,
      crosshairLabel: catppuccin.surface1,
      volumeUp: 'rgba(205, 214, 244, 0.3)',
      volumeDown: 'rgba(205, 214, 244, 0.3)',
      rsi: catppuccin.lavender,
      rsiMa: catppuccin.yellow,
      rsiBand: 'rgba(180, 190, 254, 0.08)',
      rsiLevel: catppuccin.overlay1,
      volumeMa: catppuccin.peach,
      bandBasis: catppuccin.peach,
      macdSignal: catppuccin.peach,
      band: catppuccin.sky,
      levels: catppuccin.text,
    }),
  },
  oneDarkPro: {
    name: 'oneDarkPro',
    ui: themeUi.oneDarkPro,
    chart: fromPalette(themeUi.oneDarkPro, {
      bg: oneDarkPro.editorBackground,
      text: oneDarkPro.statusBarForeground,
      grid: 'rgba(62, 68, 82, 0.5)',
      border: oneDarkPro.panelBorder,
      crosshair: oneDarkPro.comment,
      crosshairLabel: oneDarkPro.panelBorder,
      volumeUp: 'rgba(171, 178, 191, 0.3)',
      volumeDown: 'rgba(171, 178, 191, 0.3)',
      rsi: oneDarkPro.keyword,
      rsiMa: oneDarkPro.type,
      rsiBand: 'rgba(198, 120, 221, 0.08)',
      rsiLevel: oneDarkPro.comment,
      volumeMa: oneDarkPro.number,
      bandBasis: oneDarkPro.number,
      macdSignal: oneDarkPro.number,
      band: oneDarkPro.support,
      levels: oneDarkPro.listActiveSelectionForeground,
    }),
  },
  tokyoNight: {
    name: 'tokyoNight',
    ui: themeUi.tokyoNight,
    chart: fromPalette(themeUi.tokyoNight, {
      bg: tokyoNight.bg,
      text: tokyoNight.fgDark,
      grid: 'rgba(41, 46, 66, 0.6)',
      border: tokyoNight.bgHighlight,
      crosshair: tokyoNight.dark3,
      crosshairLabel: tokyoNight.fgGutter,
      volumeUp: 'rgba(192, 202, 245, 0.3)',
      volumeDown: 'rgba(192, 202, 245, 0.3)',
      rsi: tokyoNight.magenta,
      rsiMa: tokyoNight.yellow,
      rsiBand: 'rgba(187, 154, 247, 0.08)',
      rsiLevel: tokyoNight.comment,
      volumeMa: tokyoNight.orange,
      bandBasis: tokyoNight.orange,
      macdSignal: tokyoNight.orange,
      band: tokyoNight.cyan,
      levels: tokyoNight.fg,
    }),
  },
  gruvbox: {
    name: 'gruvbox',
    ui: themeUi.gruvbox,
    chart: fromPalette(themeUi.gruvbox, {
      bg: gruvbox.bg0,
      text: gruvbox.fg4,
      grid: 'rgba(60, 56, 54, 0.6)',
      border: gruvbox.bg1,
      crosshair: gruvbox.gray,
      crosshairLabel: gruvbox.bg2,
      volumeUp: 'rgba(235, 219, 178, 0.3)',
      volumeDown: 'rgba(235, 219, 178, 0.3)',
      rsi: gruvbox.purple,
      rsiMa: gruvbox.aqua,
      rsiBand: 'rgba(211, 134, 155, 0.08)',
      rsiLevel: gruvbox.gray,
      volumeMa: gruvbox.orange,
      bandBasis: gruvbox.orange,
      macdSignal: gruvbox.orange,
      band: gruvbox.blue,
      levels: gruvbox.fg0,
    }),
  },
  nord: {
    name: 'nord',
    ui: themeUi.nord,
    chart: fromPalette(themeUi.nord, {
      bg: nord.nord0,
      text: 'rgba(216, 222, 233, 0.7)',
      grid: 'rgba(59, 66, 82, 0.6)',
      border: nord.nord1,
      crosshair: 'rgba(216, 222, 233, 0.5)',
      crosshairLabel: nord.nord3,
      volumeUp: 'rgba(216, 222, 233, 0.3)',
      volumeDown: 'rgba(216, 222, 233, 0.3)',
      rsi: nord.nord15,
      rsiMa: nord.nord13,
      rsiBand: 'rgba(180, 142, 173, 0.08)',
      rsiLevel: 'rgba(216, 222, 233, 0.4)',
      volumeMa: nord.nord12,
      bandBasis: nord.nord12,
      macdSignal: nord.nord12,
      band: nord.nord9,
      levels: nord.nord6,
    }),
  },
  solarized: {
    name: 'solarized',
    ui: themeUi.solarized,
    chart: fromPalette(themeUi.solarized, {
      bg: solarized.base3,
      text: solarized.base01,
      grid: solarized.base2,
      border: solarized.base2,
      crosshair: solarized.base1,
      crosshairLabel: solarized.base02,
      volumeUp: 'rgba(88, 110, 117, 0.35)',
      volumeDown: 'rgba(88, 110, 117, 0.35)',
      rsi: solarized.magenta,
      rsiMa: solarized.yellow,
      rsiBand: 'rgba(211, 54, 130, 0.08)',
      rsiLevel: solarized.base1,
      volumeMa: solarized.orange,
      bandBasis: solarized.orange,
      macdSignal: solarized.orange,
      band: solarized.blue,
      levels: solarized.base02,
    }),
  },
}

export const THEME_OPTIONS: { name: ThemeName; label: MessageKey }[] = [
  { name: 'doji', label: 'theme.doji' },
  { name: 'midnight', label: 'theme.midnight' },
  { name: 'light', label: 'theme.light' },
  { name: 'dracula', label: 'theme.dracula' },
  { name: 'catppuccin', label: 'theme.catppuccin' },
  { name: 'oneDarkPro', label: 'theme.oneDarkPro' },
  { name: 'tokyoNight', label: 'theme.tokyoNight' },
  { name: 'gruvbox', label: 'theme.gruvbox' },
  { name: 'nord', label: 'theme.nord' },
  { name: 'solarized', label: 'theme.solarized' },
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
