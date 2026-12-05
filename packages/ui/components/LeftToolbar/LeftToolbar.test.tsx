import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { renderWithTheme } from '../../test/render'
import { declared } from '../../test/styleRules'
import { LeftToolbar } from '.'

const whileOver = (hovered: Element, element: Element, property: string): string | undefined =>
  [...document.styleSheets]
    .flatMap((sheet) => [...sheet.cssRules])
    .filter((rule): rule is CSSStyleRule => 'selectorText' in rule)
    .filter((rule) =>
      rule.selectorText.split(',').some((selector) => {
        const at = selector.indexOf(':hover')
        return at > 0 && hovered.matches(selector.slice(0, at).trim()) && element.matches(selector.replace(':hover', ''))
      }),
    )
    .map((rule) => rule.style.getPropertyValue(property))
    .filter(Boolean)
    .at(-1)

test('Should mark the active tool', () => {
  renderWithTheme(<LeftToolbar tool="trendline" onTool={() => undefined} />)
  expect(screen.getByRole('button', { name: 'Trend line' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('button', { name: 'Cursor' }).getAttribute('aria-pressed')).toBe('false')
})

test('Should report the chosen tool', async () => {
  const onTool = vi.fn()
  renderWithTheme(<LeftToolbar tool="cursor" onTool={onTool} />)
  await userEvent.setup().click(screen.getByRole('button', { name: 'Trend line' }))
  expect(onTool).toHaveBeenCalledWith('trendline')
  await userEvent.setup().click(screen.getByRole('button', { name: 'Cursor' }))
  expect(onTool).toHaveBeenLastCalledWith('cursor')
})

test('Should keep the other tools of each group in its menu and pick them from there', async () => {
  const onTool = vi.fn()
  renderWithTheme(<LeftToolbar tool="cursor" onTool={onTool} />)
  const user = userEvent.setup()
  expect(screen.queryByRole('button', { name: 'Horizontal line' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'More line tools' }))
  const lines = screen.getByRole('menu', { name: 'Line tools' })
  expect(within(lines).getAllByRole('menuitem').map((item) => item.getAttribute('aria-label'))).toEqual([
    'Trend line',
    'Horizontal line',
    'Horizontal ray',
    'Vertical line',
  ])
  await user.click(within(lines).getByRole('menuitem', { name: 'Horizontal line' }))
  expect(screen.queryByRole('menu', { name: 'Line tools' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'More shapes' }))
  await user.click(screen.getByRole('menuitem', { name: 'Horizontal zone' }))
  await user.click(screen.getByRole('button', { name: 'Text' }))
  expect(onTool.mock.calls.map(([tool]) => tool)).toEqual(['hline', 'zone', 'note'])
})

test('Should show in each group the tool picked last, or the one armed', async () => {
  const onTool = vi.fn()
  const view = renderWithTheme(<LeftToolbar tool="cursor" onTool={onTool} />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'More line tools' }))
  await user.click(screen.getByRole('menuitem', { name: 'Vertical line' }))
  expect(screen.getByRole('button', { name: 'Vertical line' })).toBeTruthy()
  view.unmount()
  renderWithTheme(<LeftToolbar tool="rect" onTool={onTool} />)
  expect(screen.getByRole('button', { name: 'Rectangle' }).getAttribute('aria-pressed')).toBe('true')
})

test('Should mark whichever drawing tool is armed', () => {
  renderWithTheme(<LeftToolbar tool="channel" onTool={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Parallel channel' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('button', { name: 'Trend line' }).getAttribute('aria-pressed')).toBe('false')
})

test('Should offer the ruler to measure and mark it while armed', async () => {
  const onTool = vi.fn()
  renderWithTheme(<LeftToolbar tool="measure" onTool={onTool} />)
  const ruler = screen.getByRole('button', { name: 'Measure' })
  expect(ruler.getAttribute('aria-pressed')).toBe('true')
  await userEvent.setup().click(ruler)
  expect(onTool).toHaveBeenCalledWith('measure')
})

test('Should offer a long and a short position', async () => {
  const onTool = vi.fn()
  renderWithTheme(<LeftToolbar tool="cursor" onTool={onTool} />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Long position' }))
  await user.click(screen.getByRole('button', { name: 'More position tools' }))
  await user.click(screen.getByRole('menuitem', { name: 'Short position' }))
  expect(onTool.mock.calls.map(([tool]) => tool)).toEqual(['long', 'short'])
})

test('Should hide every drawing, lock them and open their list from the bottom of the bar', async () => {
  const handlers = { onTool: vi.fn(), onHidden: vi.fn(), onLocked: vi.fn() }
  renderWithTheme(<LeftToolbar tool="cursor" hidden={false} locked={true} drawingsList={<div>Lista</div>} {...handlers} />)
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Hide all drawings' }))
  expect(handlers.onHidden).toHaveBeenCalledWith(true)
  const lock = screen.getByRole('button', { name: 'Lock drawings' })
  expect(lock.getAttribute('aria-pressed')).toBe('true')
  await user.click(lock)
  expect(handlers.onLocked).toHaveBeenCalledWith(false)
  expect(screen.queryByText('Lista')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Drawings list' }))
  expect(screen.getByText('Lista')).toBeTruthy()
})

test('Should move through a tool menu with the arrow keys and give the focus back to its button when it closes', async () => {
  const onTool = vi.fn()
  renderWithTheme(<LeftToolbar tool="cursor" onTool={onTool} />)
  const user = userEvent.setup()
  const more = screen.getByRole('button', { name: 'More line tools' })
  await user.click(more)
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Trend line' }))
  await user.keyboard('{ArrowDown}')
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Horizontal line' }))
  await user.keyboard('{ArrowUp}{ArrowUp}')
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Vertical line' }))
  await user.keyboard('{Home}')
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Trend line' }))
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('menu', { name: 'Line tools' })).toBeNull()
  expect(document.activeElement).toBe(more)
  await user.click(more)
  await user.keyboard('{End}{Enter}')
  expect(onTool).toHaveBeenLastCalledWith('vline')
  expect(document.activeElement).toBe(more)
})

test('Should name the tools in Spanish', async () => {
  renderWithTheme(<LeftToolbar tool="trendline" onTool={() => undefined} />, { language: 'es' })
  expect(screen.getByRole('button', { name: 'Línea de tendencia' }).getAttribute('aria-pressed')).toBe('true')
  await userEvent.setup().click(screen.getByRole('button', { name: 'Más herramientas de línea' }))
  expect(screen.getByRole('menu', { name: 'Herramientas de línea' })).toBeTruthy()
  expect(screen.getByLabelText('Herramientas')).toBeTruthy()
})

test('Should keep the corners of more tools out of sight until the pointer comes over their group', () => {
  renderWithTheme(<LeftToolbar tool="cursor" onTool={vi.fn()} />)
  for (const name of ['More line tools', 'More shapes', 'More position tools']) {
    expect(declared(screen.getByRole('button', { name }), 'opacity')).toBe('0')
  }
  const more = screen.getByRole('button', { name: 'More line tools' })
  expect(whileOver(more.parentElement!, more, 'opacity')).toBe('0.6')
  expect(whileOver(more, more, 'opacity')).toBe('1')
  expect(declared(more, 'transition')).toContain('opacity')
  expect(declared(more, 'transition', '(prefers-reduced-motion: reduce)')).toBe('none')
})

test('Should keep the corner shown on screens that cannot hover', () => {
  renderWithTheme(<LeftToolbar tool="cursor" onTool={vi.fn()} />)
  expect(declared(screen.getByRole('button', { name: 'More line tools' }), 'opacity', '(hover: none)')).toBe('0.6')
})

test('Should show the corner while the keyboard is in its group and open its menu from the keyboard', async () => {
  renderWithTheme(<LeftToolbar tool="cursor" onTool={vi.fn()} />)
  const user = userEvent.setup()
  const more = screen.getByRole('button', { name: 'More line tools' })
  await user.tab()
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Trend line' }))
  expect(declared(more, 'opacity')).toBe('0.6')
  expect(declared(screen.getByRole('button', { name: 'More shapes' }), 'opacity')).toBe('0')
  await user.tab()
  expect(document.activeElement).toBe(more)
  expect(more.getAttribute('aria-label')).toBe('More line tools')
  await user.keyboard('{Enter}')
  expect(screen.getByRole('menu', { name: 'Line tools' })).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Trend line' }))
  expect(declared(more, 'opacity')).toBe('1')
  await user.keyboard('{Escape}')
  expect(document.activeElement).toBe(more)
  expect(more.getAttribute('aria-expanded')).toBe('false')
  expect(declared(more, 'opacity')).toBe('0.6')
})
