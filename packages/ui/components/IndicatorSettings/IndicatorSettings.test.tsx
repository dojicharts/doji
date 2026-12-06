import { fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { Language } from '../../../shared/i18n/languages'
import { PALETTE } from '../../../shared/limits'
import { DEFAULT_STATE, type Indicators } from '../../../shared/types'
import { renderWithTheme } from '../../test/render'
import { IndicatorSettings, type SettingsTarget } from '.'

const setup = (target: SettingsTarget, indicators: Indicators = DEFAULT_STATE.indicators, language: Language = 'en') => {
  const onIndicators = vi.fn()
  renderWithTheme(<IndicatorSettings target={target} indicators={indicators} onIndicators={onIndicators} />, { language })
  return { onIndicators, user: userEvent.setup() }
}

const withSma = (count: number): Indicators => ({
  ...DEFAULT_STATE.indicators,
  sma: Array.from({ length: count }, (_, index) => ({ id: `s${index}`, length: 20 + index, color: PALETTE[index % PALETTE.length], width: 1 })),
})

const typeInto = async (user: ReturnType<typeof userEvent.setup>, name: string, value: string) => {
  const input = screen.getByRole('spinbutton', { name })
  await user.clear(input)
  await user.type(input, value)
}

test('Should clamp the RSI length between 2 and 100', async () => {
  const { onIndicators, user } = setup('rsi')
  const input = screen.getByRole('spinbutton', { name: 'Length' })
  await user.clear(input)
  await user.type(input, '500')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ rsi: { ...DEFAULT_STATE.indicators.rsi, length: 100 } }))
  await user.clear(input)
  await user.type(input, '1')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ rsi: { ...DEFAULT_STATE.indicators.rsi, length: 2 } }))
})

test('Should not report a length while the field is empty', async () => {
  const { onIndicators, user } = setup('rsi')
  await user.clear(screen.getByRole('spinbutton', { name: 'Length' }))
  expect(onIndicators).not.toHaveBeenCalled()
})

test('Should toggle the RSI moving average', async () => {
  const { onIndicators, user } = setup('rsi')
  await user.click(screen.getByRole('checkbox', { name: 'RSI moving average' }))
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ rsi: { ...DEFAULT_STATE.indicators.rsi, showMa: false } }))
})

test('Should change the period of a moving average', async () => {
  const { onIndicators, user } = setup({ average: 's1' }, withSma(2))
  await typeInto(user, 'Length of SMA 21', '100')
  expect(onIndicators).toHaveBeenLastCalledWith(
    expect.objectContaining({ sma: [withSma(2).sma[0], { ...withSma(2).sma[1], length: 100 }] }),
  )
})

test('Should clamp the period of a moving average between 1 and 500', async () => {
  const { onIndicators, user } = setup({ average: 's0' }, withSma(1))
  await typeInto(user, 'Length of SMA 20', '999')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ sma: [{ ...withSma(1).sma[0], length: 500 }] }))
  await typeInto(user, 'Length of SMA 20', '0')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ sma: [{ ...withSma(1).sma[0], length: 1 }] }))
})

test('Should switch a moving average between simple and exponential', async () => {
  const { onIndicators, user } = setup({ average: 's0' }, withSma(1))
  expect((screen.getByRole('radio', { name: 'SMA' }) as HTMLInputElement).checked).toBe(true)
  await user.click(screen.getByRole('radio', { name: 'EMA' }))
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ sma: [{ ...withSma(1).sma[0], kind: 'ema' }] }))
})

test('Should switch an exponential moving average back to simple', async () => {
  const sma = [{ id: 'a', length: 20, color: '#FF9800', width: 1, kind: 'ema' as const }]
  const { onIndicators, user } = setup({ average: 'a' }, { ...DEFAULT_STATE.indicators, sma })
  expect((screen.getByRole('radio', { name: 'EMA' }) as HTMLInputElement).checked).toBe(true)
  await user.click(screen.getByRole('radio', { name: 'SMA' }))
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ sma: [{ id: 'a', length: 20, color: '#FF9800', width: 1 }] }))
})

test('Should keep a hidden moving average hidden when its type changes', async () => {
  const sma = [{ id: 'a', length: 20, color: '#FF9800', width: 1, hidden: true as const }]
  const { onIndicators, user } = setup({ average: 'a' }, { ...DEFAULT_STATE.indicators, sma })
  await user.click(screen.getByRole('radio', { name: 'EMA' }))
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ sma: [{ ...sma[0], kind: 'ema' }] }))
})

test('Should offer the palette and the widths of a moving average, marking the current ones', () => {
  setup({ average: 's0' }, withSma(1))
  expect(screen.getAllByRole('button', { name: /^Color #[0-9A-F]{6} of SMA 20$/ }).length).toBeGreaterThanOrEqual(16)
  expect(screen.getByRole('button', { name: `Color ${PALETTE[0]} of SMA 20` }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('button', { name: `Color ${PALETTE[5]} of SMA 20` }).getAttribute('aria-pressed')).toBe('false')
  expect(screen.getByRole('button', { name: 'Width 1 of SMA 20' }).getAttribute('aria-pressed')).toBe('true')
})

test('Should change the colour of a moving average from the palette', async () => {
  const { onIndicators, user } = setup({ average: 's1' }, withSma(2))
  await user.click(screen.getByRole('button', { name: `Color ${PALETTE[9]} of SMA 21` }))
  expect(onIndicators).toHaveBeenLastCalledWith(
    expect.objectContaining({ sma: [withSma(2).sma[0], { ...withSma(2).sma[1], color: PALETTE[9] }] }),
  )
})

test('Should accept any colour for a moving average', () => {
  const { onIndicators } = setup({ average: 's0' }, withSma(1))
  fireEvent.change(screen.getByLabelText('Other color for SMA 20'), { target: { value: '#12ab9f' } })
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ sma: [{ ...withSma(1).sma[0], color: '#12AB9F' }] }))
})

test('Should change the width of a moving average and name each width in a tooltip', async () => {
  const { onIndicators, user } = setup({ average: 's0' }, withSma(1))
  const button = screen.getByRole('button', { name: 'Width 3 of SMA 20' })
  expect(button.getAttribute('title')).toBe('Width 3 of SMA 20')
  await user.click(button)
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ sma: [{ ...withSma(1).sma[0], width: 3 }] }))
})

test('Should set the length and the multiplier of the Bollinger Bands', async () => {
  const { onIndicators, user } = setup('bollinger', { ...DEFAULT_STATE.indicators, bollinger: { ...DEFAULT_STATE.indicators.bollinger, visible: true } })
  await typeInto(user, 'Bollinger length', '30')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ bollinger: expect.objectContaining({ length: 30, multiplier: 2 }) }))
  await typeInto(user, 'Bollinger multiplier', '3')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ bollinger: expect.objectContaining({ length: 20, multiplier: 3 }) }))
})

test('Should accept a Bollinger multiplier with decimals and keep it within its limits', async () => {
  const { onIndicators, user } = setup('bollinger')
  await typeInto(user, 'Bollinger multiplier', '1.5')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ bollinger: expect.objectContaining({ multiplier: 1.5 }) }))
  await typeInto(user, 'Bollinger multiplier', '0.1')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ bollinger: expect.objectContaining({ multiplier: 0.5 }) }))
})

test('Should keep the lengths of the indicators whole', async () => {
  const { onIndicators, user } = setup('bollinger')
  await typeInto(user, 'Bollinger length', '30.7')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ bollinger: expect.objectContaining({ length: 30 }) }))
})

test('Should set how many support and resistance levels it shows per side', async () => {
  const { onIndicators, user } = setup('levels')
  await typeInto(user, 'Levels per side', '2')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ levels: { visible: false, perSide: 2 } }))
})

test('Should set the rows of the volume profile', async () => {
  const { onIndicators, user } = setup('volumeProfile')
  await typeInto(user, 'Volume profile rows', '40')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ volumeProfile: { visible: false, rows: 40 } }))
})

test('Should set each length of the MACD on its own', async () => {
  const { onIndicators, user } = setup('macd')
  await typeInto(user, 'MACD fast length', '8')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ macd: expect.objectContaining({ fast: 8, slow: 26, signal: 9 }) }))
  await typeInto(user, 'MACD signal length', '5')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ macd: expect.objectContaining({ fast: 12, slow: 26, signal: 5 }) }))
})

test('Should set the minimum size of the open gaps', async () => {
  const { onIndicators, user } = setup('gaps')
  await typeInto(user, 'Minimum gap %', '2')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ gaps: { visible: false, minPercent: 2 } }))
})

test('Should choose which candle patterns to mark', async () => {
  const { onIndicators, user } = setup('patterns', { ...DEFAULT_STATE.indicators, patterns: { visible: true, kinds: ['doji', 'hammer'] } })
  await user.click(screen.getByRole('checkbox', { name: 'Hammer' }))
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ patterns: { visible: true, kinds: ['doji'] } }))
  await user.click(screen.getByRole('checkbox', { name: 'Bullish engulfing' }))
  expect(onIndicators).toHaveBeenLastCalledWith(
    expect.objectContaining({ patterns: { visible: true, kinds: ['doji', 'hammer', 'bullishEngulfing'] } }),
  )
})

test('Should switch the average of the volume on', async () => {
  const first = setup('volume')
  expect(screen.queryByRole('spinbutton', { name: 'Volume average length' })).toBeNull()
  await first.user.click(screen.getByRole('checkbox', { name: 'Volume moving average' }))
  expect(first.onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ volumeMa: { visible: true, length: 20 } }))
})

test('Should set the length of the average of the volume while it is on', async () => {
  const { onIndicators, user } = setup('volume', { ...DEFAULT_STATE.indicators, volumeMa: { visible: true, length: 20 } })
  await typeInto(user, 'Volume average length', '50')
  expect(onIndicators).toHaveBeenLastCalledWith(expect.objectContaining({ volumeMa: { visible: true, length: 50 } }))
})

test('Should offer nothing for the indicators without settings', () => {
  const { onIndicators } = setup('divergences')
  expect(document.body.textContent).toBe('')
  expect(onIndicators).not.toHaveBeenCalled()
})

test('Should write the fields in Spanish', () => {
  setup({ average: 's0' }, withSma(1), 'es')
  expect(screen.getByRole('radiogroup', { name: 'Tipo de SMA 20' })).toBeTruthy()
  expect(screen.getByRole('spinbutton', { name: 'Periodo de SMA 20' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Grosor 2 de SMA 20' })).toBeTruthy()
})
