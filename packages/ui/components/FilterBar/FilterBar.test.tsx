import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { SavedFilter } from '../../../shared/types'
import { themes } from '../../theme/tokens'
import { renderWithTheme } from '../../test/render'
import { FilterBar } from '.'

const filters: SavedFilter[] = [
  { id: 'f1', name: 'Sobrevendidas', scope: 'list', conditions: [{ field: 'rsi', op: 'below', value: 30 }] },
  { id: 'f2', name: 'Fuertes', scope: 'all', conditions: [{ field: 'vsSma200', op: 'above', value: 0 }] },
]

const setup = (active: SavedFilter | null = null, shown = 3) => {
  const handlers = { onApply: vi.fn(), onNew: vi.fn(), onEdit: vi.fn(), onSaveAsList: vi.fn() }
  renderWithTheme(<FilterBar filters={filters} active={active} shown={shown} total={8} {...handlers} />)
  return { handlers, user: userEvent.setup() }
}

const funnel = () => screen.getByRole('button', { name: 'Filter' })

const colorOf = (color: string) => {
  const probe = document.createElement('span')
  probe.style.color = color
  return probe.style.color
}

test('Should apply a saved filter or start a new one from its menu', async () => {
  const { handlers, user } = setup()
  expect(funnel().getAttribute('title')).toBe('Filter')
  await user.click(funnel())
  const menu = screen.getByRole('menu', { name: 'Saved filters' })
  expect(within(menu).getByRole('menuitemradio', { name: 'Fuertes · all watchlists' })).toBeTruthy()
  for (const name of ['Edit filter', 'Save as list', 'Clear filter']) expect(within(menu).queryByRole('menuitem', { name })).toBeNull()
  await user.click(within(menu).getByRole('menuitemradio', { name: 'Sobrevendidas' }))
  expect(handlers.onApply).toHaveBeenCalledWith('f1')
  await user.click(funnel())
  await user.click(screen.getByRole('menuitem', { name: 'New filter…' }))
  expect(handlers.onNew).toHaveBeenCalled()
})

test('Should mark the applied filter on the funnel and say its name and how many symbols match', async () => {
  const { user } = setup(filters[0])
  expect(funnel().getAttribute('title')).toBe('Sobrevendidas · 3 of 8')
  expect(getComputedStyle(funnel()).color).toBe(colorOf(themes.midnight.ui.accent))
  expect(funnel().querySelector('[aria-hidden="true"]:not(svg)')).toBeTruthy()
  await user.click(funnel())
  const menu = screen.getByRole('menu', { name: 'Saved filters' })
  expect(within(menu).getByText('Sobrevendidas · 3 of 8')).toBeTruthy()
  expect(within(menu).getByRole('menuitemradio', { name: 'Sobrevendidas' }).getAttribute('aria-checked')).toBe('true')
  expect(within(menu).getByRole('menuitemradio', { name: 'Fuertes · all watchlists' }).getAttribute('aria-checked')).toBe('false')
  expect(getComputedStyle(within(menu).getByRole('menuitemradio', { name: 'Sobrevendidas' })).color).toBe(colorOf(themes.midnight.ui.accent))
  expect(getComputedStyle(within(menu).getByRole('menuitemradio', { name: 'Fuertes · all watchlists' })).color).not.toBe(colorOf(themes.midnight.ui.accent))
})

test('Should not mark the funnel while no filter is applied', () => {
  setup()
  expect(getComputedStyle(funnel()).color).not.toBe(colorOf(themes.midnight.ui.accent))
  expect(funnel().querySelector('[aria-hidden="true"]:not(svg)')).toBeNull()
})

test('Should edit, save as a list or clear the applied filter from its menu', async () => {
  const { handlers, user } = setup(filters[0])
  const picks: [string, () => void][] = [
    ['Edit filter', () => expect(handlers.onEdit).toHaveBeenCalled()],
    ['Save as list', () => expect(handlers.onSaveAsList).toHaveBeenCalled()],
    ['Clear filter', () => expect(handlers.onApply).toHaveBeenCalledWith(null)],
  ]
  for (const [name, called] of picks) {
    await user.click(funnel())
    await user.click(screen.getByRole('menuitem', { name }))
    called()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(funnel())
  }
})

test('Should not offer to save as a list a filter that no symbol matches', async () => {
  const { user } = setup(filters[0], 0)
  await user.click(funnel())
  expect((screen.getByRole('menuitem', { name: 'Save as list' }) as HTMLButtonElement).disabled).toBe(true)
})

test('Should open the menu with Enter or Space, walk it with the arrows and close it with Escape back on the funnel', async () => {
  const { user } = setup(filters[0])
  funnel().focus()
  await user.keyboard('{Enter}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Sobrevendidas' }))
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Fuertes · all watchlists' }))
  await user.keyboard('{End}')
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Clear filter' }))
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Sobrevendidas' }))
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('menu')).toBeNull()
  expect(document.activeElement).toBe(funnel())
  await user.keyboard('[Space]')
  expect(document.activeElement).toBe(screen.getByRole('menuitemradio', { name: 'Sobrevendidas' }))
  await user.keyboard('{Escape}')
  expect(document.activeElement).toBe(funnel())
  await user.keyboard('{ArrowUp}')
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Clear filter' }))
})

test('Should skip the disabled save as a list item when walking the menu', async () => {
  const { user } = setup(filters[0], 0)
  funnel().focus()
  await user.keyboard('{ArrowUp}')
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Clear filter' }))
  await user.keyboard('{ArrowUp}')
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Edit filter' }))
})

test('Should close the menu on a click outside', async () => {
  const { user } = setup()
  await user.click(funnel())
  expect(screen.getByRole('menu')).toBeTruthy()
  await user.click(document.body)
  expect(screen.queryByRole('menu')).toBeNull()
})

test('Should write the filter menu in Spanish', async () => {
  const handlers = { onApply: vi.fn(), onNew: vi.fn(), onEdit: vi.fn(), onSaveAsList: vi.fn() }
  renderWithTheme(<FilterBar filters={filters} active={filters[1]} shown={3} total={8} {...handlers} />, { language: 'es' })
  expect(screen.getByRole('button', { name: 'Filtro' }).getAttribute('title')).toBe('Fuertes · 3 de 8')
  await userEvent.setup().click(screen.getByRole('button', { name: 'Filtro' }))
  expect(screen.getByRole('menuitemradio', { name: 'Fuertes · todas las listas' })).toBeTruthy()
  for (const name of ['Nuevo filtro…', 'Editar filtro', 'Guardar como lista', 'Quitar el filtro'])
    expect(screen.getByRole('menuitem', { name })).toBeTruthy()
})
