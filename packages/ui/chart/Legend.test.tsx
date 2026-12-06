import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThemeProvider } from 'styled-components'
import { render } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { DEFAULT_STATE, type Indicators, type SymbolInfo } from '../../shared/types'
import { renderWithTheme } from '../test/render'
import { declared } from '../test/styleRules'
import { withAlpha } from '../theme/alpha'
import { THEME_OPTIONS, themes } from '../theme/tokens'
import { LanguageProvider } from '../i18n/LanguageContext'
import { Legend } from './Legend'
import type { HoverValues } from './seriesData'

const info = { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' }

const values: HoverValues = {
  bar: { time: '2026-11-23', open: 347.78, high: 352.6, low: 345.44, close: 350.29, volume: 28_767_814 },
  previousClose: 342.56,
  volumeMa: null,
  rsi: 56.318,
  rsiMa: 48.1,
  smas: [],
  bands: null,
  macd: null,
}

const text = (): string => document.body.textContent ?? ''

type Options = {
  values?: HoverValues | null
  indicators?: Indicators
  rsiPaneTop?: number | null
  macdPaneTop?: number | null
  timeframe?: 'D' | 'W'
  info?: SymbolInfo
  earnings?: string | null
  dividend?: string | null
  inEuros?: boolean
}

const setup = (over: Options = {}) =>
  renderWithTheme(
    <Legend
      info={over.info ?? info}
      timeframe={over.timeframe ?? 'D'}
      values={over.values === undefined ? values : over.values}
      indicators={over.indicators ?? DEFAULT_STATE.indicators}
      rsiPaneTop={over.rsiPaneTop === undefined ? 500 : over.rsiPaneTop}
      macdPaneTop={over.macdPaneTop ?? null}
      earnings={over.earnings ?? null}
      dividend={over.dividend ?? null}
      inEuros={over.inEuros ?? false}
    />,
  )

test('Should show name, timeframe and exchange', () => {
  setup()
  expect(screen.getByText('Apple Inc. · 1D · NASDAQ')).toBeTruthy()
})

test('Should show the logo of the company before its name', () => {
  setup()
  expect(document.querySelector('img')?.getAttribute('src')).toBe('/api/logo?symbol=AAPL')
})

test('Should name the weekly timeframe', () => {
  setup({ timeframe: 'W' })
  expect(screen.getByText('Apple Inc. · 1W · NASDAQ')).toBeTruthy()
})

test('Should show OHLC and the change against the previous close', () => {
  setup()
  expect(['347.78', '352.60', '345.44', '350.29'].map((value) => screen.getAllByText(value).length)).toEqual([1, 1, 1, 1])
  expect(screen.getByText('+7.73 (+2.26%)')).toBeTruthy()
})

test('Should measure the change against the open when there is no previous bar', () => {
  setup({ values: { ...values, bar: { ...values.bar, open: 10, close: 9 }, previousClose: null } })
  expect(screen.getByText('−1.00 (−10.00%)')).toBeTruthy()
})

test('Should show the volume only while the indicator is on', () => {
  setup()
  expect(screen.getByText('28.77M')).toBeTruthy()
  const hidden = { ...DEFAULT_STATE.indicators, volume: { visible: false, hidden: false } }
  setup({ indicators: hidden })
  expect(screen.getAllByText('28.77M')).toHaveLength(1)
})

test('Should show the RSI and its average over the RSI pane', () => {
  setup()
  expect(screen.getByText('RSI 14 close')).toBeTruthy()
  expect(screen.getByText('56.32')).toBeTruthy()
  expect(screen.getByText('48.10')).toBeTruthy()
})

test('Should hide the average when it is switched off', () => {
  setup({
    indicators: { ...DEFAULT_STATE.indicators, rsi: { visible: true, hidden: false, length: 21, showMa: false } },
  })
  expect(screen.getByText('RSI 21 close')).toBeTruthy()
  expect(screen.queryByText('48.10')).toBeNull()
})

test('Should hide the RSI legend without an RSI pane', () => {
  setup({ rsiPaneTop: null })
  expect(text()).not.toContain('RSI')
  setup({
    indicators: { ...DEFAULT_STATE.indicators, rsi: { visible: false, hidden: false, length: 14, showMa: true } },
  })
  expect(text()).not.toContain('RSI')
})

test('Should leave out RSI values during the warm-up', () => {
  setup({ values: { ...values, rsi: null, rsiMa: null } })
  expect(screen.getByText('RSI 14 close')).toBeTruthy()
  expect(screen.queryByText('56.32')).toBeNull()
})

test('Should show each moving average with its period and value', () => {
  const sma = [
    { id: 'a', length: 20, color: '#FF9800', width: 1 },
    { id: 'b', length: 50, color: '#2962FF', width: 2 },
  ]
  setup({ values: { ...values, smas: [345.123, null] }, indicators: { ...DEFAULT_STATE.indicators, sma } })
  expect(screen.getByText('SMA 20 close')).toBeTruthy()
  expect(screen.getByText('345.12')).toBeTruthy()
  expect(screen.getByText('SMA 50 close')).toBeTruthy()
})

test('Should not mention moving averages when there are none', () => {
  setup()
  expect(text()).not.toContain('SMA')
})

test('Should show only the title when there are no values', () => {
  setup({ values: null })
  expect(screen.getByText('Apple Inc. · 1D · NASDAQ')).toBeTruthy()
  expect(text()).not.toContain('Vol')
})

test('Should name an exponential moving average as such', () => {
  const indicators = { ...DEFAULT_STATE.indicators, sma: [{ id: 'a', length: 21, color: '#FF9800', width: 1, kind: 'ema' as const }] }
  setup({ indicators, values: { ...values, smas: [348.2] } })
  expect(text()).toContain('EMA 21 close')
  expect(text()).not.toContain('SMA 21')
})

test('Should show the average of the volume next to the volume while it is on', () => {
  const indicators = { ...DEFAULT_STATE.indicators, volumeMa: { visible: true, length: 20 } }
  setup({ indicators, values: { ...values, volumeMa: 31_500_000 } })
  expect(text()).toContain('31.5M')
})

test('Should not show the average of the volume while it is off', () => {
  setup({ values: { ...values, volumeMa: 31_500_000 } })
  expect(text()).not.toContain('31.5M')
})

test('Should show the three values of the Bollinger Bands with their settings', () => {
  const indicators = { ...DEFAULT_STATE.indicators, bollinger: { visible: true, hidden: false, length: 20, multiplier: 2 } }
  setup({
    indicators,
    values: { ...values, bands: { basis: 340.5, upper: 355.25, lower: 325.75 } },
  })
  expect(text()).toContain('BB 20 2')
  expect(text()).toContain('340.50')
  expect(text()).toContain('355.25')
  expect(text()).toContain('325.75')
})

test('Should not mention the Bollinger Bands while they are off', () => {
  setup({ values: { ...values, bands: { basis: 340.5, upper: 355.25, lower: 325.75 } } })
  expect(text()).not.toContain('BB 20')
})

test('Should show the MACD, its signal and its histogram over the MACD pane', () => {
  const indicators = { ...DEFAULT_STATE.indicators, macd: { visible: true, hidden: false, fast: 12, slow: 26, signal: 9 } }
  setup({ indicators, macdPaneTop: 600, values: { ...values, macd: { line: 1.234, signal: 0.9, histogram: 0.334 } } })
  expect(text()).toContain('MACD 12 26 9')
  expect(text()).toContain('1.23')
  expect(text()).toContain('0.90')
  expect(text()).toContain('0.33')
})

test('Should hide the MACD legend without a MACD pane', () => {
  const indicators = { ...DEFAULT_STATE.indicators, macd: { visible: true, hidden: false, fast: 12, slow: 26, signal: 9 } }
  setup({ indicators, macdPaneTop: null, values: { ...values, macd: { line: 1.234, signal: 0.9, histogram: 0.334 } } })
  expect(text()).not.toContain('MACD')
})

test('Should show the prices of a forex pair with the decimals of forex', () => {
  renderWithTheme(
    <Legend
      info={{ symbol: 'EURUSD=X', name: 'EUR/USD', exchange: 'Forex' }}
      timeframe="D"
      values={{ ...values, bar: { time: '2026-11-23', open: 1.09039, high: 1.09673, low: 1.08991, close: 1.096731, volume: 0 }, previousClose: 1.0906 }}
      indicators={DEFAULT_STATE.indicators}
      rsiPaneTop={null}
      macdPaneTop={null}
    />,
  )
  expect(text()).toContain('1.0967')
  expect(text()).toContain('1.0899')
})

test('Should show the change and the MACD of a forex pair with the decimals of forex', () => {
  const indicators = { ...DEFAULT_STATE.indicators, macd: { visible: true, hidden: false, fast: 12, slow: 26, signal: 9 } }
  setup({
    info: { symbol: 'EURUSD=X', name: 'EUR/USD', exchange: 'Forex' },
    indicators,
    macdPaneTop: 600,
    values: {
      ...values,
      bar: { time: '2026-11-23', open: 1.09, high: 1.095, low: 1.089, close: 1.094, volume: 0 },
      previousClose: 1.09,
      macd: { line: 0.0012, signal: 0.0008, histogram: 0.0004 },
    },
  })
  expect(text()).toContain('+0.0040 (+0.37%)')
  expect(text()).toContain('0.0012')
  expect(text()).toContain('0.0008')
  expect(text()).toContain('0.0004')
})

test('Should say when the next earnings come, and nothing without them', () => {
  const first = setup({ earnings: 'Earnings Jan 28, 2027' })
  expect(screen.getByText('Earnings Jan 28, 2027')).toBeTruthy()
  first.unmount()
  setup()
  expect(text()).not.toContain('Earnings')
})

test('Should show the dividend paid on the bar under the cursor', () => {
  const first = setup({ dividend: 'Dividend 0.26' })
  expect(screen.getByText('Dividend 0.26')).toBeTruthy()
  first.unmount()
  setup()
  expect(text()).not.toContain('Dividend')
})

test('Should say when the prices are shown in euros', () => {
  setup({ inEuros: true })
  expect(screen.getByText('Apple Inc. · 1D · NASDAQ · in EUR')).toBeTruthy()
})

test('Should write the legend in Spanish', () => {
  renderWithTheme(
    <Legend
      info={info}
      timeframe="W"
      values={{ ...values, smas: [358.1] }}
      indicators={{ ...DEFAULT_STATE.indicators, sma: [{ id: 'a', length: 50, color: '#fff', width: 1 }] }}
      rsiPaneTop={null}
      macdPaneTop={null}
      inEuros
    />,
    { language: 'es' },
  )
  expect(text()).toContain('1S')
  expect(text()).toContain('en EUR')
  expect(text()).toContain('SMA 50 cierre')
})

const withBands: Indicators = { ...DEFAULT_STATE.indicators, bollinger: { visible: true, hidden: false, length: 20, multiplier: 2 } }

const band = { basis: 340.5, upper: 355.25, lower: 325.75 }

const row = (label: string): HTMLElement => screen.getByText(label).parentElement as HTMLElement

const editable = (over: Options = {}) => {
  const onIndicators = vi.fn()
  const view = renderWithTheme(
    <Legend
      info={info}
      timeframe="D"
      values={over.values === undefined ? values : over.values}
      indicators={over.indicators ?? DEFAULT_STATE.indicators}
      rsiPaneTop={over.rsiPaneTop === undefined ? 500 : over.rsiPaneTop}
      macdPaneTop={over.macdPaneTop ?? null}
      onIndicators={onIndicators}
    />,
  )
  return { onIndicators, user: userEvent.setup({ pointerEventsCheck: 0 }), ...view }
}

test('Should put each moving average on its own line', () => {
  const sma = [ { id: 'a', length: 20, color: '#FF9800', width: 1 }, { id: 'b', length: 50, color: '#2962FF', width: 2 } ]
  setup({ values: { ...values, smas: [345.123, 340.5] }, indicators: { ...DEFAULT_STATE.indicators, sma } })
  const first = row('SMA 20 close')
  const second = row('SMA 50 close')
  expect(first).not.toBe(second)
  expect(first.parentElement).toBe(second.parentElement)
  expect(first.textContent).toBe('SMA 20 close345.12')
  expect(second.textContent).toBe('SMA 50 close340.50')
})

test('Should name each value', () => {
  const indicators: Indicators = {
    ...withBands,
    volumeMa: { visible: true, length: 20 },
    macd: { visible: true, hidden: false, fast: 12, slow: 26, signal: 9 },
  }
  setup({
    indicators,
    macdPaneTop: 600,
    values: { ...values, volumeMa: 25_100_000, bands: band, macd: { line: 1.234, signal: 0.9, histogram: 0.334 } },
  })
  expect(row('Vol').textContent).toBe('Vol28.77MMA25.1M')
  expect(row('BB 20 2').textContent).toBe('BB 20 2U355.25M340.50L325.75')
  expect(row('RSI 14 close').textContent).toBe('RSI 14 close56.32MA48.10')
  expect(row('MACD 12 26 9').textContent).toBe('MACD 12 26 9Hist0.33MACD1.23Signal0.90')
})

test.each(THEME_OPTIONS.map((option) => option.name))(
  'Should lay a translucent background of the chart colour under the legend in the %s theme',
  (name) => {
    render(
      <ThemeProvider theme={themes[name]}>
        <LanguageProvider language="en">
          <Legend info={info} timeframe="D" values={values} indicators={DEFAULT_STATE.indicators} rsiPaneTop={500} macdPaneTop={null} />
        </LanguageProvider>
      </ThemeProvider>,
    )
    const rows = [...document.querySelectorAll('[data-legend-row]')]
    expect(rows).toHaveLength(3)
    rows.forEach((row) => expect(declared(row, 'background')).toBe(withAlpha(themes[name].chart.bg, 0.85)))
    document.querySelectorAll('[data-legend]').forEach((box) => expect(declared(box, 'background')).toBeUndefined())
  },
)

test('Should never split the name of an indicator, and let its values go to the next line instead', () => {
  setup({ indicators: withBands })
  const name = screen.getByText('BB 20 2')
  expect(declared(name, 'white-space')).toBe('nowrap')
  expect(declared(name, 'flex-shrink')).toBe('0')
  expect(declared(name.nextElementSibling as Element, 'flex-wrap')).toBe('wrap')
})

test('Should keep the buttons of a row out of its width and out of the way of the pointer until they show', () => {
  editable({ indicators: withBands })
  const actions = screen.getByRole('button', { name: 'Hide Bollinger Bands' }).parentElement as Element
  expect(declared(actions, 'position')).toBe('absolute')
  expect(declared(actions, 'left')).toBe('100%')
  expect(declared(actions, 'pointer-events')).toBe('none')
})

test('Should move the focus into the settings of a row when they open from its gear', async () => {
  const { user } = editable({ indicators: withBands })
  await user.click(screen.getByRole('button', { name: 'Settings of Bollinger Bands' }))
  expect(document.activeElement).toBe(screen.getByRole('spinbutton', { name: 'Bollinger length' }))
})

test('Should offer hide, settings and remove only when it can change the indicators', () => {
  setup({ indicators: withBands })
  expect(screen.queryByRole('button')).toBeNull()
  editable({ indicators: withBands })
  expect(screen.getByRole('button', { name: 'Hide Bollinger Bands' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Settings of Bollinger Bands' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Remove Bollinger Bands' })).toBeTruthy()
  ;['Volume', 'RSI'].forEach((name) => expect(screen.getByRole('button', { name: `Hide ${name}` })).toBeTruthy())
})

test('Should name the buttons of a moving average and of the MACD', () => {
  const sma = [{ id: 'a', length: 21, color: '#FF9800', width: 1, kind: 'ema' as const }]
  editable({
    indicators: { ...DEFAULT_STATE.indicators, sma, macd: { visible: true, hidden: false, fast: 12, slow: 26, signal: 9 } },
    macdPaneTop: 600,
  })
  expect(screen.getByRole('button', { name: 'Hide EMA 21' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Remove MACD' })).toBeTruthy()
})

test('Should hide an indicator without removing it', async () => {
  const { onIndicators, user } = editable({ indicators: withBands })
  await user.click(screen.getByRole('button', { name: 'Hide Bollinger Bands' }))
  expect(onIndicators).toHaveBeenCalledWith({ ...withBands, bollinger: { ...withBands.bollinger, hidden: true } })
})

test('Should hide one moving average and not the others', async () => {
  const sma = [ { id: 'a', length: 20, color: '#FF9800', width: 1 }, { id: 'b', length: 50, color: '#2962FF', width: 2 } ]
  const { onIndicators, user } = editable({ indicators: { ...DEFAULT_STATE.indicators, sma } })
  await user.click(screen.getByRole('button', { name: 'Hide SMA 50' }))
  expect(onIndicators).toHaveBeenCalledWith({ ...DEFAULT_STATE.indicators, sma: [sma[0], { ...sma[1], hidden: true }] })
})

test('Should show a hidden indicator dimmed with no values and a button to show it', async () => {
  const hidden = { ...withBands, bollinger: { ...withBands.bollinger, hidden: true } }
  const { onIndicators, user } = editable({ indicators: hidden, values: { ...values, bands: band } })
  expect(screen.queryByText('355.25')).toBeNull()
  expect(declared(screen.getByText('BB 20 2'), 'opacity')).toBe('0.5')
  expect(row('BB 20 2').textContent).toBe('BB 20 2')
  await user.click(screen.getByRole('button', { name: 'Show Bollinger Bands' }))
  expect(onIndicators).toHaveBeenCalledWith({ ...hidden, bollinger: { ...hidden.bollinger, hidden: false } })
})

test('Should keep the buttons of a hidden indicator in sight and the others for the hover', () => {
  const hidden = { ...withBands, bollinger: { ...withBands.bollinger, hidden: true } }
  editable({ indicators: hidden })
  const actions = (name: string) => screen.getByRole('button', { name }).parentElement as HTMLElement
  expect(declared(actions('Show Bollinger Bands'), 'opacity')).toBe('1')
  expect(declared(actions('Hide Volume'), 'opacity')).toBe('0')
})

test('Should open the same settings as the panel from the gear and close them with Escape back on the gear', async () => {
  const { onIndicators, user } = editable({ indicators: withBands })
  const gear = screen.getByRole('button', { name: 'Settings of Bollinger Bands' })
  await user.click(gear)
  const settings = screen.getByRole('group', { name: 'Settings of Bollinger Bands' })
  expect(within(settings).getByRole('spinbutton', { name: 'Bollinger length' })).toBeTruthy()
  await user.clear(within(settings).getByRole('spinbutton', { name: 'Bollinger length' }))
  await user.type(within(settings).getByRole('spinbutton', { name: 'Bollinger length' }), '30')
  expect(onIndicators).toHaveBeenLastCalledWith({ ...withBands, bollinger: { ...withBands.bollinger, length: 30 } })
  const heard = vi.fn()
  window.addEventListener('keydown', heard)
  await user.keyboard('{Escape}')
  window.removeEventListener('keydown', heard)
  expect(heard).not.toHaveBeenCalled()
  expect(screen.queryByRole('group', { name: 'Settings of Bollinger Bands' })).toBeNull()
  expect(document.activeElement).toBe(gear)
})

test('Should open one window of settings at a time and close it with its button or a click outside', async () => {
  const { user } = editable({ indicators: withBands })
  await user.click(screen.getByRole('button', { name: 'Settings of Bollinger Bands' }))
  await user.click(screen.getByRole('button', { name: 'Settings of Volume' }))
  expect(screen.getAllByRole('group')).toHaveLength(1)
  expect(screen.getByRole('group', { name: 'Settings of Volume' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Close settings' }))
  expect(screen.queryByRole('group')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Settings of RSI' }))
  expect(screen.getByRole('group', { name: 'Settings of RSI' })).toBeTruthy()
  await user.click(document.body)
  await waitFor(() => expect(screen.queryByRole('group')).toBeNull())
})

test('Should raise the box that has its settings open over the bar of a line', async () => {
  const { user } = editable({ indicators: withBands })
  const box = () => screen.getByRole('button', { name: 'Hide Bollinger Bands' }).closest('[data-legend]') as HTMLElement
  expect(declared(box(), 'z-index')).toBe('3')
  await user.click(screen.getByRole('button', { name: 'Settings of Bollinger Bands' }))
  expect(declared(box(), 'z-index')).toBe('5')
})

test('Should remove an indicator', async () => {
  const { onIndicators, user } = editable({ indicators: withBands })
  await user.click(screen.getByRole('button', { name: 'Remove Bollinger Bands' }))
  expect(onIndicators).toHaveBeenCalledWith({ ...withBands, bollinger: { ...withBands.bollinger, visible: false } })
})

test('Should remove a moving average from the list', async () => {
  const sma = [{ id: 'a', length: 20, color: '#FF9800', width: 1 }]
  const { onIndicators, user } = editable({ indicators: { ...DEFAULT_STATE.indicators, sma } })
  await user.click(screen.getByRole('button', { name: 'Remove SMA 20' }))
  expect(onIndicators).toHaveBeenCalledWith({ ...DEFAULT_STATE.indicators, sma: [] })
})

test('Should reach the buttons with the Tab key', async () => {
  const { user } = editable()
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Hide Volume' }))
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Settings of Volume' }))
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove Volume' }))
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Hide RSI' }))
})

test('Should write the labels in Spanish', () => {
  renderWithTheme(
    <Legend
      info={info}
      timeframe="D"
      values={{ ...values, bands: band, volumeMa: 25_100_000 }}
      indicators={{ ...withBands, volumeMa: { visible: true, length: 20 } }}
      rsiPaneTop={500}
      macdPaneTop={null}
      onIndicators={vi.fn()}
    />,
    { language: 'es' },
  )
  expect(row('BB 20 2').textContent).toBe('BB 20 2Sup355.25Med340.50Inf325.75')
  expect(row('Vol').textContent).toBe('Vol28.77MMedia25.1M')
  expect(screen.getByRole('button', { name: 'Ocultar Bandas de Bollinger' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Ajustes de Volumen' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Quitar RSI' })).toBeTruthy()
})
