import { expect, test } from 'vitest'
import { translator } from '../../shared/i18n/translate'
import { PALETTES } from '../../shared/palettes'
import type { ThemeName } from '../../shared/types'
import { readableTextOn } from './alpha'
import { RADIUS, SPACE, THEME_OPTIONS, TYPE, font, themes } from './tokens'

const TRADINGVIEW_BLUE = '#2962FF'

test('Should offer the ten themes, the first three as before', () => {
  expect(THEME_OPTIONS.map((option) => [option.name, translator('en')(option.label)])).toEqual([
    ['doji', 'Doji'],
    ['midnight', 'Midnight'],
    ['light', 'Light'],
    ['dracula', 'Dracula'],
    ['catppuccin', 'Catppuccin'],
    ['oneDarkPro', 'One Dark Pro'],
    ['tokyoNight', 'Tokyo Night'],
    ['gruvbox', 'Gruvbox'],
    ['nord', 'Nord'],
    ['solarized', 'Solarized'],
  ])
  expect(THEME_OPTIONS.map((option) => translator('es')(option.label))).toEqual([
    'Doji',
    'Medianoche',
    'Claro',
    'Dracula',
    'Catppuccin',
    'One Dark Pro',
    'Tokyo Night',
    'Gruvbox',
    'Nord',
    'Solarized',
  ])
  THEME_OPTIONS.forEach((option) => expect(themes[option.name].name).toBe(option.name))
})

test('Should keep in Midnight the look doji had until now', () => {
  const { ui, chart } = themes.midnight
  expect([ui.panel, ui.separator, ui.gap, ui.popup, ui.accent, ui.up, ui.down]).toEqual([
    '#000000',
    '#222222',
    4,
    '#1E222D',
    TRADINGVIEW_BLUE,
    '#22AB94',
    '#F23645',
  ])
  expect([chart.bg, chart.up, chart.down, chart.line]).toEqual(['#131722', '#089981', '#F23645', TRADINGVIEW_BLUE])
})

test('Should give the doji theme its own accent, backgrounds and candles', () => {
  const doji = themes.doji
  const midnight = themes.midnight
  expect(doji.ui.accent).toBe('#7C5CFF')
  expect(doji.chart.line).toBe(doji.ui.accent)
  ;(['panel', 'bg', 'popup', 'separator', 'up', 'down'] as const).forEach((token) => expect(doji.ui[token]).not.toBe(midnight.ui[token]))
  ;(['bg', 'up', 'down', 'rsi'] as const).forEach((token) => expect(doji.chart[token]).not.toBe(midnight.chart[token]))
})

test('Should never use the TradingView blue in the doji theme', () => {
  const colours = [...Object.values(themes.doji.ui), ...Object.values(themes.doji.chart)].map(String)
  expect(colours.some((colour) => colour.toUpperCase().includes(TRADINGVIEW_BLUE.slice(1)))).toBe(false)
})

const NEW_THEMES = ['dracula', 'catppuccin', 'oneDarkPro', 'tokyoNight', 'gruvbox', 'nord', 'solarized'] as const

type Rgb = [number, number, number]

const rgbOfHex = (hex: string): Rgb => [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)) as Rgb

const rgbaOf = (colour: string): { rgb: Rgb; alpha: number } | null => {
  const match = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(colour)
  return match ? { rgb: [Number(match[1]), Number(match[2]), Number(match[3])], alpha: Number(match[4]) } : null
}

const luminanceOf = (rgb: Rgb): number => {
  const [red, green, blue] = rgb.map((channel) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

const contrastOf = (foreground: string, background: string): number => {
  const behind = rgbOfHex(background)
  const front = rgbaOf(foreground)
  const over = front ? (front.rgb.map((channel, index) => channel * front.alpha + behind[index] * (1 - front.alpha)) as Rgb) : rgbOfHex(foreground)
  const [lighter, darker] = [luminanceOf(over), luminanceOf(behind)].sort((first, second) => second - first)
  return (lighter + 0.05) / (darker + 0.05)
}

test('Should give the label of the extended price WCAG AA contrast in every theme and session', () => {
  THEME_OPTIONS.forEach(({ name }) => {
    const { preMarket, postMarket } = themes[name].ui
    ;[preMarket, postMarket].forEach((colour) => expect(contrastOf(readableTextOn(colour), colour), `${name} ${colour}`).toBeGreaterThanOrEqual(4.5))
  })
})

test('Should give every theme a veil that matches its chart', () => {
  expect(themes.doji.ui.veil).toBe('rgba(21, 20, 18, 0.6)')
  expect(themes.midnight.ui.veil).toBe('rgba(19, 23, 34, 0.6)')
  expect(themes.light.ui.veil).toBe('rgba(255, 255, 255, 0.6)')
  THEME_OPTIONS.forEach(({ name }) => {
    const veil = rgbaOf(themes[name].ui.veil)
    expect(veil?.rgb).toEqual(rgbOfHex(themes[name].chart.bg))
    expect(veil?.alpha).toBe(0.6)
  })
})

test('Should take every colour of the new themes from their official palette', () => {
  NEW_THEMES.forEach((name) => {
    const palette = Object.values(PALETTES[name]).map((hex) => hex.toUpperCase())
    const colours = [...Object.entries(themes[name].ui), ...Object.entries(themes[name].chart)].filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[0] !== 'font' && entry[0] !== 'scheme',
    )
    colours.forEach(([token, colour]) => {
      const alpha = rgbaOf(colour)
      const official = alpha ? [...palette.map((hex) => rgbOfHex(hex).join(',')), '0,0,0'].includes(alpha.rgb.join(',')) : palette.includes(colour.toUpperCase())
      expect(official, `${name} ${token} ${colour}`).toBe(true)
    })
  })
})

test('Should give the text of the new themes WCAG AA contrast', () => {
  NEW_THEMES.forEach((name) => {
    const { ui, chart } = themes[name]
    ;(['text', 'textMuted'] as const).forEach((token) =>
      (['bg', 'panel', 'popup'] as const).forEach((surface) => expect(contrastOf(ui[token], ui[surface]), `${name} ${token} on ${surface}`).toBeGreaterThanOrEqual(4.5)),
    )
    expect(contrastOf(chart.text, chart.bg), `${name} chart text`).toBeGreaterThanOrEqual(4.5)
  })
})

test('Should give the text on the accent of the new dark themes WCAG AA contrast', () => {
  NEW_THEMES.filter((name) => name !== 'solarized').forEach((name) => {
    const { ui } = themes[name]
    expect(contrastOf(ui.onAccent, ui.accent), `${name} on accent`).toBeGreaterThanOrEqual(4.5)
  })
})

test('Should give the text on the Solarized accent the most contrast its palette allows', () => {
  const { ui } = themes.solarized
  expect(contrastOf(ui.onAccent, ui.accent)).toBeGreaterThanOrEqual(4)
})

test('Should tell apart the row picked from the row under the pointer in the new themes', () => {
  NEW_THEMES.forEach((name) => {
    const { ui } = themes[name]
    expect(ui.active, name).not.toBe(ui.hover)
  })
})

test('Should mark Light and Solarized as the light themes', () => {
  const light = (Object.keys(themes) as ThemeName[]).filter((name) => themes[name].ui.scheme === 'light')
  expect(light).toEqual(['light', 'solarized'])
})

test('Should offer spacing in steps of four pixels with a half step', () => {
  expect(Object.values(SPACE)).toEqual([2, 4, 8, 12, 16, 24])
  Object.values(SPACE).forEach((step) => expect(step === 2 || step % 4 === 0).toBe(true))
})

test('Should offer four type sizes, each with its weight', () => {
  expect(Object.entries(TYPE).map(([name, step]) => [name, step.size, step.weight])).toEqual([
    ['caption', 11, 600],
    ['small', 12, 400],
    ['body', 13, 400],
    ['label', 14, 400],
  ])
})

test('Should offer three radii', () => {
  expect(Object.values(RADIUS)).toEqual([4, 6, 999])
})

test('Should write a type step as its size and weight', () => {
  expect(font('caption')).toBe('font-size: 11px; font-weight: 600;')
  expect(font('body')).toBe('font-size: 13px; font-weight: 400;')
})
