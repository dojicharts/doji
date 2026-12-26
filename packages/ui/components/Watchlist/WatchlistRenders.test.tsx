import { expect, test, vi } from 'vitest'
import { ThemeProvider } from 'styled-components'
import type { ListItem, Quote } from '../../../shared/types'
import { LanguageProvider } from '../../i18n/LanguageContext'
import { renderWithTheme } from '../../test/render'
import { themes } from '../../theme/tokens'
import { Watchlist } from '.'

// Each render of a row draws its logo once.
const drawn = vi.hoisted(() => [] as string[])

vi.mock('../SymbolLogo', () => ({
  SymbolLogo: ({ symbol }: { symbol: string }) => {
    drawn.push(symbol)
    return null
  },
}))

const items: ListItem[] = ['AAPL', 'MSFT', 'KO'].map((symbol) => ({ symbol, name: symbol, exchange: 'NYSE' }))

const quote = (symbol: string, price: number): Quote => ({ symbol, price, change: 1, changePercent: 1 })

const nothing = () => undefined

const handlers = {
  onSelect: nothing,
  onRemove: nothing,
  onMove: nothing,
  onAdd: nothing,
  onAddSection: nothing,
  onRenameSection: nothing,
  onRemoveSection: nothing,
  onSort: nothing,
  onFlag: nothing,
}

test('Should render again only the row whose price is new', () => {
  const quotes = { AAPL: quote('AAPL', 1), MSFT: quote('MSFT', 2), KO: quote('KO', 3) }
  const list = (prices: Record<string, Quote>) => <Watchlist items={items} quotes={prices} activeSymbol="AAPL" sort={null} {...handlers} />
  const { rerender } = renderWithTheme(list(quotes))
  drawn.length = 0

  rerender(
    <ThemeProvider theme={themes.midnight}>
      <LanguageProvider language="en">{list({ ...quotes, MSFT: quote('MSFT', 4) })}</LanguageProvider>
    </ThemeProvider>,
  )

  expect(drawn).toEqual(['MSFT'])
})
