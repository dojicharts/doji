import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { Earnings, SymbolList } from '../../../shared/types'
import { renderWithTheme } from '../../test/render'
import { EarningsCalendar } from '.'

const lists: SymbolList[] = [
  {
    id: 'tech',
    name: 'Tecnología',
    items: [
      { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' },
      { symbol: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NASDAQ' },
    ],
  },
  { id: 'fav', name: 'Hola', items: [{ symbol: 'KO', name: 'The Coca-Cola Company', exchange: 'NYSE' }] },
]

const earnings: Record<string, Earnings> = {
  AAPL: { past: ['2026-11-02'], next: '2026-11-26', nextIsEstimate: false, timing: { '2026-11-26': 'post' } },
  NVDA: { past: [], next: '2026-11-25', nextIsEstimate: true, timing: { '2026-11-25': 'pre' } },
  KO: { past: [], next: '2026-12-02', nextIsEstimate: false },
}

const setup = (over: { pending?: number; badge?: boolean } = {}) => {
  const handlers = { onPick: vi.fn(), onClose: vi.fn(), onBadge: vi.fn() }
  renderWithTheme(
    <EarningsCalendar
      lists={lists}
      earnings={earnings}
      pending={over.pending ?? 0}
      today="2026-11-24"
      badge={over.badge ?? false}
      {...handlers}
    />,
  )
  return { handlers, user: userEvent.setup() }
}

const day = (name: RegExp) => screen.getByRole('group', { name })

test('Should open on the current week, from Monday to Friday, with who reports each day', () => {
  setup()
  expect(screen.getByRole('dialog', { name: 'Earnings calendar' })).toBeTruthy()
  expect(screen.getByText('Nov 23 – Nov 27, 2026')).toBeTruthy()
  expect(screen.getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual([
    'Mon Nov 23',
    'Tue Nov 24',
    'Wed Nov 25',
    'Thu Nov 26',
    'Fri Nov 27',
  ])
  expect(within(day(/Wed Nov 25/)).getByRole('button', { name: /NVDA/ })).toBeTruthy()
  expect(within(day(/Thu Nov 26/)).getByRole('button', { name: /AAPL/ })).toBeTruthy()
})

test('Should say when a report comes before the opening or after the close and when its date is only a guess', () => {
  setup()
  expect(screen.getByRole('button', { name: 'NVDA, NVIDIA Corporation, before the opening, estimated date' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'AAPL, Apple Inc., after the close' })).toBeTruthy()
})

test('Should move to the next week and back to this one', async () => {
  const { user } = setup()
  await user.click(screen.getByRole('button', { name: 'Next week' }))
  expect(screen.getByText('Nov 30 – Dec 4, 2026')).toBeTruthy()
  expect(within(day(/Wed Dec 2/)).getByRole('button', { name: /KO/ })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'This week' }))
  expect(screen.getByText('Nov 23 – Nov 27, 2026')).toBeTruthy()
})

test('Should show only the symbols of the chosen list', async () => {
  const { user } = setup()
  await user.selectOptions(screen.getByRole('combobox', { name: 'Show' }), 'fav')
  expect(screen.queryByRole('button', { name: /AAPL/ })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Next week' }))
  expect(screen.getByRole('button', { name: /KO/ })).toBeTruthy()
})

test('Should open the chart of a symbol and close', async () => {
  const { handlers, user } = setup()
  await user.click(screen.getByRole('button', { name: /AAPL/ }))
  expect(handlers.onPick).toHaveBeenCalledWith('AAPL')
})

test('Should say how many dates are still on their way', () => {
  setup({ pending: 12 })
  expect(screen.getByRole('status').textContent).toBe('Loading earnings dates… 12 left')
})

test('Should switch the earnings warning of the watchlist on and close with Escape', async () => {
  const { handlers, user } = setup()
  await user.click(screen.getByRole('checkbox', { name: 'Warn in the watchlist when earnings are less than a week away' }))
  expect(handlers.onBadge).toHaveBeenCalledWith(true)
  await user.keyboard('{Escape}')
  expect(handlers.onClose).toHaveBeenCalled()
})

test('Should take the focus when it opens, so Escape closes it at once, and give the focus back when it closes', async () => {
  const opener = document.createElement('button')
  opener.textContent = 'Earnings calendar'
  document.body.append(opener)
  opener.focus()
  const onClose = vi.fn()
  const view = renderWithTheme(
    <EarningsCalendar lists={lists} earnings={earnings} pending={0} today="2026-11-24" badge={false} onBadge={vi.fn()} onPick={vi.fn()} onClose={onClose} />,
  )
  const dialog = screen.getByRole('dialog', { name: 'Earnings calendar' })
  expect(dialog.contains(document.activeElement)).toBe(true)
  await userEvent.setup().keyboard('{Escape}')
  expect(onClose).toHaveBeenCalled()
  view.unmount()
  expect(document.activeElement).toBe(opener)
  opener.remove()
})

test('Should keep Tab inside the dialog', async () => {
  const { user } = setup()
  const dialog = screen.getByRole('dialog', { name: 'Earnings calendar' })
  const checkbox = screen.getByRole('checkbox', { name: 'Warn in the watchlist when earnings are less than a week away' })
  checkbox.focus()
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Previous week' }))
  await user.tab({ shift: true })
  expect(document.activeElement).toBe(checkbox)
  expect(dialog.contains(document.activeElement)).toBe(true)
})

test('Should say the day of each report of the weekend', () => {
  const weekend: Record<string, Earnings> = { AAPL: { past: [], next: '2026-11-29', nextIsEstimate: false } }
  renderWithTheme(
    <EarningsCalendar lists={lists} earnings={weekend} pending={0} today="2026-11-24" badge={false} onBadge={vi.fn()} onPick={vi.fn()} onClose={vi.fn()} />,
  )
  const entry = within(day(/^Weekend/)).getByRole('button', { name: /^AAPL/ })
  expect(entry.textContent).toContain('Sun')
  expect(entry.getAttribute('aria-label')).toContain('Sun Nov 29')
})

const spanishLists: SymbolList[] = [{ id: 'tech', name: 'Tecnología', items: [{ symbol: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NASDAQ' }] }]

const spanishEarnings: Record<string, Earnings> = {
  NVDA: { past: [], next: '2026-11-25', nextIsEstimate: true, timing: { '2026-11-25': 'pre' } },
}

const setupInSpanish = (pending: number) =>
  renderWithTheme(
    <EarningsCalendar lists={spanishLists} earnings={spanishEarnings} pending={pending} today="2026-11-24" badge={false} onBadge={vi.fn()} onPick={vi.fn()} onClose={vi.fn()} />,
    { language: 'es' },
  )

test('Should show the week, the days and the labels in Spanish', () => {
  setupInSpanish(0)
  expect(screen.getByRole('dialog', { name: 'Calendario de resultados' })).toBeTruthy()
  expect(screen.getByText('23 nov – 27 nov 2026')).toBeTruthy()
  expect(screen.getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual([
    'lun 23 nov',
    'mar 24 nov',
    'mié 25 nov',
    'jue 26 nov',
    'vie 27 nov',
  ])
  expect(screen.getByRole('button', { name: 'Semana siguiente' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Esta semana' })).toBeTruthy()
  expect(within(screen.getByRole('group', { name: /mié 25 nov/ })).getByRole('button', { name: 'NVDA, NVIDIA Corporation, antes de la apertura, fecha estimada' })).toBeTruthy()
})

test('Should say how many dates are left to load in the singular and the plural', () => {
  const view = setupInSpanish(1)
  expect(screen.getByRole('status').textContent).toBe('Cargando las fechas de resultados… falta 1')
  view.unmount()
  setupInSpanish(3)
  expect(screen.getByRole('status').textContent).toBe('Cargando las fechas de resultados… faltan 3')
})
