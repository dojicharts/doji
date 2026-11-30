// The colours and measures of each theme, here so that the app and the page doji serves on its own look the same.
import type { ThemeName } from './types'

export type ThemeUi = {
  bg: string
  panel: string
  popup: string
  border: string
  separator: string
  gap: number
  text: string
  textMuted: string
  hover: string
  active: string
  accent: string
  onAccent: string
  up: string
  down: string
  preMarket: string
  postMarket: string
  shadow: string
  veil: string
  font: string
}

const FONT = "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif"

export const themeUi: Record<ThemeName, ThemeUi> = {
  doji: {
    bg: '#151412',
    panel: '#0E0D0C',
    popup: '#1C1A17',
    border: '#2E2B27',
    separator: '#24221F',
    gap: 4,
    text: '#ECE7DE',
    textMuted: '#8F897E',
    hover: '#24221F',
    active: '#2A2347',
    accent: '#7C5CFF',
    onAccent: '#FFFFFF',
    up: '#3CC68A',
    down: '#F25C69',
    preMarket: '#F0A04B',
    postMarket: '#7DB4F0',
    shadow: 'rgba(0, 0, 0, 0.6)',
    veil: 'rgba(21, 20, 18, 0.6)',
    font: FONT,
  },
  midnight: {
    bg: '#131722',
    panel: '#000000',
    popup: '#1E222D',
    border: '#2A2E39',
    separator: '#222222',
    gap: 4,
    text: '#D1D4DC',
    textMuted: '#787B86',
    hover: '#2A2E39',
    active: '#142E61',
    accent: '#2962FF',
    onAccent: '#FFFFFF',
    up: '#22AB94',
    down: '#F23645',
    preMarket: '#FF9800',
    postMarket: '#5B9CF6',
    shadow: 'rgba(0, 0, 0, 0.5)',
    veil: 'rgba(19, 23, 34, 0.6)',
    font: FONT,
  },
  light: {
    bg: '#FFFFFF',
    panel: '#FFFFFF',
    popup: '#FFFFFF',
    border: '#E0E3EB',
    separator: '#E0E3EB',
    gap: 1,
    text: '#131722',
    textMuted: '#787B86',
    hover: '#F0F3FA',
    active: '#E3EFFD',
    accent: '#2962FF',
    onAccent: '#FFFFFF',
    up: '#089981',
    down: '#F23645',
    preMarket: '#FF9800',
    postMarket: '#5B9CF6',
    shadow: 'rgba(0, 0, 0, 0.15)',
    veil: 'rgba(255, 255, 255, 0.6)',
    font: FONT,
  },
}
