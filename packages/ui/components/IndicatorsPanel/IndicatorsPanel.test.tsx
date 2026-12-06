import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { type KeyboardEvent, useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Language } from '../../../shared/i18n/languages'
import { PALETTE } from '../../../shared/limits'
import { DEFAULT_STATE, type Indicators } from '../../../shared/types'
import { themes } from '../../theme/tokens'
import { renderWithTheme } from '../../test/render'
import { declared } from '../../test/styleRules'
import { moveInMenu } from '../TopBar/menuKeys'
import * as TopBarStyles from '../TopBar/styles'
import { IndicatorsPanel } from '.'

const GROUPS = ['On the price', 'Panes', 'Signals', 'Marks']

// The panel as the bar holds it: in a menu that walks with the arrow keys, and that keeps what is chosen.
const Harness = ({ start, onChange }: { start: Indicators; onChange: (indicators: Indicators) => void }) => {
  const [indicators, setIndicators] = useState(start)
  return (
    <TopBarStyles.IndicatorsMenu
      role="dialog"
      aria-label="Indicators"
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => moveInMenu(event, event.currentTarget)}
    >
      <IndicatorsPanel
        indicators={indicators}
        onIndicators={(next) => {
          setIndicators(next)
          onChange(next)
        }}
      />
    </TopBarStyles.IndicatorsMenu>
  )
}

const setup = (indicators: Indicators = DEFAULT_STATE.indicators, language: Language = 'en') => {
  const onChange = vi.fn()
  renderWithTheme(<Harness start={indicators} onChange={onChange} />, { language })
  return { onChange, user: userEvent.setup() }
}

const withSma = (count: number): Indicators => ({
  ...DEFAULT_STATE.indicators,
  sma: Array.from({ length: count }, (_, index) => ({ id: `s${index}`, length: 20 + index, color: PALETTE[index % PALETTE.length], width: 1 })),
})

const ALL_ON: Indicators = {
  ...DEFAULT_STATE.indicators,
  bollinger: { ...DEFAULT_STATE.indicators.bollinger, visible: true },
  macd: { ...DEFAULT_STATE.indicators.macd, visible: true },
  levels: { visible: true, perSide: 3 },
  volumeProfile: { visible: true, rows: 24 },
  gaps: { visible: true, minPercent: 1 },
  patterns: { ...DEFAULT_STATE.indicators.patterns, visible: true },
  divergences: { visible: true },
}

const rowsOf = (): string[] => screen.getAllByRole('switch').map((item) => item.closest('label')?.textContent ?? '')

test('Should show the four groups in order with a switch for each indicator', () => {
  setup()
  expect(screen.getAllByRole('group').map((group) => group.firstElementChild?.textContent)).toEqual(GROUPS)
  expect(rowsOf()).toEqual([
    'Bollinger Bands',
    'Support & resistance',
    'Volume profile',
    'Open gaps',
    'Volume',
    'RSI',
    'MACD',
    'Candle patterns',
    'RSI divergences',
    'Earnings marks',
    'Dividend marks',
  ])
  expect((screen.getByRole('switch', { name: 'RSI' }) as HTMLInputElement).checked).toBe(true)
  expect((screen.getByRole('switch', { name: 'MACD' }) as HTMLInputElement).checked).toBe(false)
})

test('Should report an indicator switched on or off', async () => {
  const { onChange, user } = setup()
  await user.click(screen.getByRole('switch', { name: 'Bollinger Bands' }))
  expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_STATE.indicators, bollinger: { visible: true, hidden: false, length: 20, multiplier: 2 } })
  await user.click(screen.getByRole('switch', { name: 'Volume' }))
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ volume: { visible: false, hidden: false } }))
  await user.click(screen.getByRole('switch', { name: 'Earnings marks' }))
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ marks: { earnings: false, dividends: true } }))
  await user.click(screen.getByRole('switch', { name: 'Dividend marks' }))
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ marks: { earnings: false, dividends: false } }))
  await user.click(screen.getByRole('switch', { name: 'RSI divergences' }))
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ divergences: { visible: true } }))
})

test('Should show an indicator again when it is switched on after being hidden', async () => {
  const { onChange, user } = setup({ ...DEFAULT_STATE.indicators, rsi: { ...DEFAULT_STATE.indicators.rsi, hidden: true } })
  await user.click(screen.getByRole('switch', { name: 'RSI' }))
  await user.click(screen.getByRole('switch', { name: 'RSI' }))
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ rsi: expect.objectContaining({ visible: true, hidden: false }) }))
})

test('Should keep the list as long while indicators are switched on', async () => {
  const { user } = setup()
  const before = rowsOf()
  await user.click(screen.getByRole('switch', { name: 'Bollinger Bands' }))
  await user.click(screen.getByRole('switch', { name: 'MACD' }))
  expect(rowsOf()).toEqual(before)
  expect(screen.queryByRole('spinbutton')).toBeNull()
})

test('Should declare a fixed height', () => {
  setup(ALL_ON)
  const panel = screen.getByRole('dialog', { name: 'Indicators' })
  expect(declared(panel, 'height')).toMatch(/^min\(520px, /)
  expect(declared(panel, 'max-height')).toBeDefined()
})

test('Should filter by name, by abbreviation and without caring for case or accents', async () => {
  const { user } = setup()
  const search = screen.getByRole('searchbox', { name: 'Search indicators' })
  await user.type(search, 'bol')
  expect(rowsOf()).toEqual(['Bollinger Bands'])
  expect(screen.getAllByRole('group')).toHaveLength(1)
  await user.clear(search)
  await user.type(search, 'RSI')
  expect(rowsOf()).toEqual(['RSI', 'RSI divergences'])
  await user.clear(search)
  await user.type(search, 'BB')
  expect(rowsOf()).toEqual(['Bollinger Bands'])
  await user.clear(search)
  await user.type(search, 'vol')
  expect(rowsOf()).toEqual(['Volume profile', 'Volume'])
  await user.clear(search)
  await user.type(search, 'S/R')
  expect(rowsOf()).toEqual(['Support & resistance'])
})

test.each(['MOVIL', 'móvil', 'medias'])('Should find the moving averages in Spanish by %s, whatever the accents', async (word) => {
  const { user } = setup(withSma(1), 'es')
  await user.type(screen.getByRole('searchbox', { name: 'Buscar indicadores' }), word)
  expect(screen.getByText('SMA 20')).toBeTruthy()
  expect(screen.queryAllByRole('switch')).toHaveLength(0)
})

test('Should find an indicator by its Spanish name', async () => {
  const { user } = setup(DEFAULT_STATE.indicators, 'es')
  await user.type(screen.getByRole('searchbox', { name: 'Buscar indicadores' }), 'bandas')
  expect(rowsOf()).toEqual(['Bandas de Bollinger'])
})

test('Should say when nothing matches', async () => {
  const { user } = setup()
  await user.type(screen.getByRole('searchbox', { name: 'Search indicators' }), 'zzz')
  expect(screen.getByText('No indicator matches “zzz”')).toBeTruthy()
  expect(screen.queryAllByRole('switch')).toHaveLength(0)
  expect(screen.queryByRole('button', { name: 'Add moving average' })).toBeNull()
})

test.each(['sma', 'EMA', 'average', 'moving'])('Should show the moving averages when searching for %s', async (word) => {
  const { user } = setup(withSma(2))
  await user.type(screen.getByRole('searchbox', { name: 'Search indicators' }), word)
  expect(screen.getByText('SMA 20')).toBeTruthy()
  expect(screen.getByText('SMA 21')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Add moving average' })).toBeTruthy()
  expect(screen.queryAllByRole('switch')).toHaveLength(0)
})

test('Should open the settings of an indicator in place of the list and go back with the back button', async () => {
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: 'Settings of Bollinger Bands' }))
  expect(screen.queryByRole('switch', { name: 'RSI' })).toBeNull()
  expect(screen.getByRole('spinbutton', { name: 'Bollinger length' })).toBeTruthy()
  expect(screen.getByText('Bollinger Bands')).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('spinbutton', { name: 'Bollinger length' }))
  await user.click(screen.getByRole('button', { name: 'Back to the indicators' }))
  expect(screen.getByRole('switch', { name: 'RSI' })).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Settings of Bollinger Bands' }))
})

test('Should go back from the settings with Escape without closing the menu, and let the next Escape through', async () => {
  const { user } = setup()
  const heard = vi.fn()
  window.addEventListener('keydown', heard)
  await user.click(screen.getByRole('button', { name: 'Settings of MACD' }))
  expect(screen.getByRole('spinbutton', { name: 'MACD fast length' })).toBeTruthy()
  await user.keyboard('{Escape}')
  expect(heard).not.toHaveBeenCalled()
  expect(screen.getByRole('switch', { name: 'MACD' })).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Settings of MACD' }))
  await user.keyboard('{Escape}')
  expect(heard).toHaveBeenCalledTimes(1)
  window.removeEventListener('keydown', heard)
})

test('Should keep the settings in the same panel, whose height does not change', async () => {
  const { user } = setup()
  const panel = screen.getByRole('dialog', { name: 'Indicators' })
  const height = declared(panel, 'height')
  await user.click(screen.getByRole('button', { name: 'Settings of Candle patterns' }))
  expect(screen.getByRole('dialog', { name: 'Indicators' })).toBe(panel)
  expect(declared(panel, 'height')).toBe(height)
})

test('Should not offer a gear to the indicators without settings', () => {
  setup()
  ;['RSI divergences', 'Earnings marks', 'Dividend marks'].forEach((name) => {
    expect(screen.queryByRole('button', { name: `Settings of ${name}` })).toBeNull()
  })
  ;['Bollinger Bands', 'Support & resistance', 'Volume profile', 'Open gaps', 'Volume', 'RSI', 'MACD', 'Candle patterns'].forEach((name) => {
    expect(screen.getByRole('button', { name: `Settings of ${name}` })).toBeTruthy()
  })
})

test('Should add up to six moving averages and remove one, each row with its colour and name', async () => {
  const { onChange, user } = setup(withSma(2))
  expect(screen.getByText('SMA 20')).toBeTruthy()
  const dot = screen.getByText('SMA 20').previousElementSibling as HTMLElement
  expect(dot.getAttribute('aria-hidden')).toBe('true')
  await user.click(screen.getByRole('button', { name: 'Add moving average' }))
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ sma: [...withSma(2).sma, expect.objectContaining({ length: 50 })] }))
  await user.click(screen.getByRole('button', { name: 'Remove SMA 20' }))
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ sma: expect.not.arrayContaining([expect.objectContaining({ id: 's0' })]) }))
})

test('Should not offer more than six moving averages', async () => {
  const { onChange, user } = setup(withSma(6))
  const add = screen.getByRole('button', { name: 'Add moving average' })
  expect(add.hasAttribute('disabled')).toBe(true)
  await user.click(add)
  expect(onChange).not.toHaveBeenCalled()
})

test('Should open the settings of a moving average from its row', async () => {
  const { user } = setup(withSma(1))
  await user.click(screen.getByRole('button', { name: 'Settings of SMA 20' }))
  expect(screen.getByRole('spinbutton', { name: 'Length of SMA 20' })).toBeTruthy()
  expect(screen.getByRole('radiogroup', { name: 'Type of SMA 20' })).toBeTruthy()
})

test('Should count the active ones at the top', async () => {
  const { user } = setup()
  expect(screen.getByText('4 active')).toBeTruthy()
  await user.click(screen.getByRole('switch', { name: 'MACD' }))
  expect(screen.getByText('5 active')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Add moving average' }))
  expect(screen.getByText('6 active')).toBeTruthy()
})

test('Should say how many are active in the singular and in Spanish', () => {
  const none: Indicators = {
    ...DEFAULT_STATE.indicators,
    volume: { visible: false, hidden: false },
    rsi: { ...DEFAULT_STATE.indicators.rsi, visible: false },
    marks: { earnings: true, dividends: false },
  }
  setup(none, 'es')
  expect(screen.getByText('1 activo')).toBeTruthy()
})

test('Should ask before resetting to defaults and do nothing on Cancel', async () => {
  const { onChange, user } = setup(withSma(2))
  await user.click(screen.getByRole('button', { name: 'Reset to defaults' }))
  expect(screen.getByText('Reset every indicator? Your moving averages will be removed.')).toBeTruthy()
  expect(onChange).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onChange).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reset to defaults' }))
  await user.click(screen.getByRole('button', { name: 'Reset to defaults' }))
  await user.click(screen.getByRole('button', { name: 'Reset' }))
  expect(onChange).toHaveBeenCalledWith(DEFAULT_STATE.indicators)
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reset to defaults' }))
  expect(screen.getAllByRole('switch').length).toBeGreaterThan(0)
  expect(within(screen.getByRole('dialog')).queryByText('SMA 20')).toBeNull()
})

test('Should go down from the search to the first switch with the arrow key', async () => {
  const { user } = setup()
  screen.getByRole('searchbox', { name: 'Search indicators' }).focus()
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add moving average' }))
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('switch', { name: 'Bollinger Bands' }))
})

const fade = () => document.querySelector('[data-fade]') as Element

const sizes = (scrollHeight: number, clientHeight: number) => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(scrollHeight)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(clientHeight)
}

afterEach(() => vi.restoreAllMocks())

test('Should fade the foot of the list while there is more under its last row', () => {
  sizes(800, 400)
  setup()
  expect(declared(fade(), 'opacity')).toBe('1')
})

test('Should not fade the foot of the list when all of it is in sight', () => {
  sizes(400, 400)
  setup()
  expect(declared(fade(), 'opacity')).toBe('0')
})

test('Should draw an off switch that stands out from the panel', () => {
  setup()
  const off = screen.getByRole('switch', { name: 'Bollinger Bands' })
  const [red, green, blue] = [1, 3, 5].map((start) => parseInt(themes.midnight.ui.textMuted.slice(start, start + 2), 16))
  expect(declared(off, 'background')).toBe(`rgb(${red}, ${green}, ${blue})`)
})
