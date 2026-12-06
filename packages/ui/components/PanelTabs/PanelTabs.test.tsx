import { act, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { PanelTab } from '../../domain/panelTabs'
import { renderWithTheme } from '../../test/render'
import { PanelTabs } from '.'

type Setup = { open?: PanelTab | null; height?: number; marks?: { position: boolean; notes: boolean }; symbol?: string }

const setup = ({ open = null, height, marks = { position: false, notes: false }, symbol = 'KO' }: Setup = {}, language: 'en' | 'es' = 'en') => {
  const onToggle = vi.fn()
  const onHeight = vi.fn()
  renderWithTheme(
    <PanelTabs symbol={symbol} open={open} onToggle={onToggle} height={height} onHeight={onHeight} marks={marks}>
      <div>what the tab shows</div>
    </PanelTabs>,
    { language },
  )
  const heights = () => onHeight.mock.calls.map(([value]) => value as number)
  return { onToggle, onHeight, heights, user: userEvent.setup() }
}

beforeEach(() => {
  vi.stubGlobal('innerHeight', 900)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(80)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const tabs = () => screen.getAllByRole('tab')

test('Should show four tabs in a tablist and the ticker once', () => {
  setup()
  const list = screen.getByRole('tablist', { name: 'Symbol panels' })
  expect(within(list).getAllByRole('tab').map((tab) => tab.getAttribute('aria-label'))).toEqual([
    'Position in KO',
    'Company sheet for KO',
    'News for KO',
    'Notes for KO',
  ])
  expect(screen.getAllByText('KO')).toHaveLength(1)
  expect(list.textContent).not.toContain('KO')
})

test('Should give the whole ticker as a tooltip for when it is cut', () => {
  setup({ symbol: 'EURUSD=X' })
  expect(screen.getByText('EURUSD').getAttribute('title')).toBe('EURUSD')
})

test('Should show the ticker the way the list does', () => {
  setup({ symbol: 'EURUSD=X' })
  expect(screen.getByText('EURUSD')).toBeTruthy()
})

test('Should show only the bar while everything is folded', () => {
  setup()
  expect(screen.queryByRole('tabpanel')).toBeNull()
  expect(screen.queryByRole('separator')).toBeNull()
  expect(tabs().every((tab) => tab.getAttribute('aria-selected') === 'false' && tab.getAttribute('aria-expanded') === 'false')).toBe(true)
})

test('Should ask to open the panel of a tab and to fold it with a second click', async () => {
  const { onToggle, user } = setup()
  await user.click(screen.getByRole('tab', { name: 'Company sheet for KO' }))
  expect(onToggle).toHaveBeenLastCalledWith('company')
  await user.click(screen.getByRole('tab', { name: 'Company sheet for KO' }))
  expect(onToggle).toHaveBeenCalledTimes(2)
})

test('Should show what the open tab brings in one panel labelled by its tab', () => {
  setup({ open: 'notes' })
  const panel = screen.getByRole('tabpanel')
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
  expect(panel.textContent).toBe('what the tab shows')
  expect(panel.getAttribute('aria-labelledby')).toBe(screen.getByRole('tab', { name: 'Notes for KO' }).id)
  expect(screen.getByRole('tab', { name: 'Notes for KO' }).getAttribute('aria-controls')).toBe(panel.id)
  expect(screen.getByRole('tabpanel', { name: 'Notes for KO' })).toBe(panel)
})

test('Should keep only the open tab selected', () => {
  setup({ open: 'news' })
  expect(tabs().filter((tab) => tab.getAttribute('aria-selected') === 'true').map((tab) => tab.getAttribute('aria-label'))).toEqual(['News for KO'])
  expect(tabs().filter((tab) => tab.hasAttribute('aria-controls'))).toHaveLength(1)
})

test('Should put the panel under the bar', () => {
  setup({ open: 'news' })
  const list = screen.getByRole('tablist')
  const panel = screen.getByRole('tabpanel')
  expect(list.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('Should mark a note and a position on their tabs, and nothing without them', () => {
  const { unmount } = renderWithTheme(
    <PanelTabs symbol="KO" open={null} onToggle={vi.fn()} height={undefined} onHeight={vi.fn()} marks={{ position: true, notes: true }}>
      {null}
    </PanelTabs>,
  )
  expect(within(screen.getByRole('tab', { name: 'Notes for KO' })).getByRole('img', { name: 'Has a note' })).toBeTruthy()
  expect(within(screen.getByRole('tab', { name: 'Position in KO' })).getByRole('img', { name: 'Has a position' })).toBeTruthy()
  expect(screen.getAllByRole('img')).toHaveLength(2)
  unmount()
  setup()
  expect(screen.queryByRole('img')).toBeNull()
})

test('Should mark only the position, or only the note', () => {
  setup({ marks: { position: true, notes: false } })
  expect(screen.getByRole('img', { name: 'Has a position' })).toBeTruthy()
  expect(screen.queryByRole('img', { name: 'Has a note' })).toBeNull()
})

test('Should move between the tabs with the arrows without opening them', async () => {
  const { onToggle, user } = setup()
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Position in KO' }))
  await user.keyboard('{ArrowRight}')
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Company sheet for KO' }))
  await user.keyboard('{ArrowRight}{ArrowRight}')
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Notes for KO' }))
  await user.keyboard('{ArrowRight}')
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Position in KO' }))
  await user.keyboard('{ArrowLeft}')
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Notes for KO' }))
  expect(onToggle).not.toHaveBeenCalled()
})

test('Should go to the first and the last tab with Home and End', async () => {
  const { onToggle, user } = setup()
  await user.tab()
  await user.keyboard('{End}')
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Notes for KO' }))
  await user.keyboard('{Home}')
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Position in KO' }))
  expect(onToggle).not.toHaveBeenCalled()
})

test('Should open a tab with Enter and fold it with Space', async () => {
  const { onToggle, user } = setup()
  await user.tab()
  await user.keyboard('{ArrowRight}{Enter}')
  expect(onToggle).toHaveBeenLastCalledWith('company')
  await user.keyboard(' ')
  expect(onToggle).toHaveBeenCalledTimes(2)
  expect(onToggle).toHaveBeenLastCalledWith('company')
})

test('Should keep one tab in the tab order: the one that had the focus, or the open one at the start', async () => {
  const { unmount } = renderWithTheme(
    <PanelTabs symbol="KO" open="news" onToggle={vi.fn()} height={undefined} onHeight={vi.fn()} marks={{ position: false, notes: false }}>
      {null}
    </PanelTabs>,
  )
  expect(tabs().filter((tab) => tab.tabIndex === 0).map((tab) => tab.getAttribute('aria-label'))).toEqual(['News for KO'])
  unmount()
  const { user } = setup()
  expect(tabs().filter((tab) => tab.tabIndex === 0)).toHaveLength(1)
  await user.click(screen.getByRole('tab', { name: 'Company sheet for KO' }))
  expect(tabs().filter((tab) => tab.tabIndex === 0).map((tab) => tab.getAttribute('aria-label'))).toEqual(['Company sheet for KO'])
})

test('Should leave the bar for the panel with Tab, from whichever tab has the focus', async () => {
  const onToggle = vi.fn()
  renderWithTheme(
    <PanelTabs symbol="KO" open="notes" onToggle={onToggle} height={undefined} onHeight={vi.fn()} marks={{ position: false, notes: false }}>
      <textarea aria-label="the note" />
    </PanelTabs>,
  )
  const user = userEvent.setup()
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('separator', { name: 'Panel height' }))
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Notes for KO' }))
  await user.keyboard('{Home}')
  expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Position in KO' }))
  await user.tab()
  expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'the note' }))
})

test('Should give each tab its name as a tooltip', () => {
  setup()
  expect(tabs().map((tab) => tab.getAttribute('title'))).toEqual(['Position', 'Company', 'News', 'Notes'])
})

// jsdom lays nothing out: what the tabs and the bar measure is told here.
const measures = (tabsWidth: number, barWidth: number) => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('role') === 'tablist' ? tabsWidth : 0
  })
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return this.querySelector('[role="tablist"]') ? barWidth : 0
  })
}

const bar = () => screen.getByRole('tablist').parentElement as HTMLElement

test('Should keep the names of the tabs while they fit beside the room for the ticker', () => {
  measures(320, 384)
  setup()
  expect(bar().hasAttribute('data-compact')).toBe(false)
})

test('Should show only the icons when the names do not fit beside the room for the ticker', () => {
  measures(320, 383)
  setup()
  expect(bar().hasAttribute('data-compact')).toBe(true)
})

test('Should decide the same for any ticker, with or without a note or a position', () => {
  measures(320, 400)
  const { unmount } = renderWithTheme(
    <PanelTabs symbol="EURUSD=X" open={null} onToggle={vi.fn()} height={undefined} onHeight={vi.fn()} marks={{ position: true, notes: true }}>
      {null}
    </PanelTabs>,
  )
  expect(bar().hasAttribute('data-compact')).toBe(false)
  unmount()
  setup({ symbol: 'GOOGL' })
  expect(bar().hasAttribute('data-compact')).toBe(false)
})

test('Should hide the names of the tabs only in that case', () => {
  setup()
  const label = screen.getByText('Company')
  const sheets = [...document.styleSheets].map((sheet) => [...sheet.cssRules].map((rule) => rule.cssText).join('\n')).join('\n')
  const own = [...label.classList].find((name) => sheets.includes(`.${name}`)) ?? ''
  expect(sheets).toMatch(new RegExp(`\\[data-compact\\][^{]*\\.${own}[^{]*\\{[^}]*display: none`))
})

test('Should measure again when the list is resized', () => {
  let resize: () => void = () => undefined
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  let width = 400
  measures(320, 400)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return this.querySelector('[role="tablist"]') ? width : 0
  })
  setup()
  expect(bar().hasAttribute('data-compact')).toBe(false)
  width = 340
  act(() => resize())
  expect(bar().hasAttribute('data-compact')).toBe(true)
  width = 400
  act(() => resize())
  expect(bar().hasAttribute('data-compact')).toBe(false)
})

test('Should keep the height of the panel inside its limits for the screen readers', () => {
  setup({ open: 'news', height: 5000 })
  expect(screen.getByRole('separator', { name: 'Panel height' }).getAttribute('aria-valuenow')).toBe('540')
})

test('Should say the height of the open panel and its limits on the edge that resizes it', () => {
  setup({ open: 'news', height: 200 })
  const edge = screen.getByRole('separator', { name: 'Panel height' })
  expect(edge.getAttribute('aria-orientation')).toBe('horizontal')
  expect(edge.getAttribute('aria-valuenow')).toBe('200')
  expect(edge.getAttribute('aria-valuemin')).toBe('80')
  expect(edge.getAttribute('aria-valuemax')).toBe('540')
  expect(edge.getAttribute('title')).toBe('Drag to resize the panel')
})

test('Should make the panel taller when its edge is dragged up and shorter when dragged down', () => {
  const { heights } = setup({ open: 'news', height: 200 })
  const edge = screen.getByRole('separator', { name: 'Panel height' })
  fireEvent.pointerDown(edge, { button: 0, clientY: 600 })
  fireEvent.pointerMove(window, { clientY: 540 })
  fireEvent.pointerMove(window, { clientY: 650 })
  expect(heights()).toEqual([260, 150])
})

test('Should stop the panel at 80 px and at 60% of the window', () => {
  const { heights } = setup({ open: 'news', height: 200 })
  fireEvent.pointerDown(screen.getByRole('separator', { name: 'Panel height' }), { button: 0, clientY: 600 })
  fireEvent.pointerMove(window, { clientY: 10 })
  fireEvent.pointerMove(window, { clientY: 900 })
  expect(heights()).toEqual([540, 80])
})

test('Should stop following the pointer once it is released or with another button', () => {
  const { heights } = setup({ open: 'news', height: 200 })
  const edge = screen.getByRole('separator', { name: 'Panel height' })
  fireEvent.pointerDown(edge, { button: 2, clientY: 600 })
  fireEvent.pointerMove(window, { clientY: 500 })
  fireEvent.pointerDown(edge, { button: 0, clientY: 600 })
  fireEvent.pointerUp(window)
  fireEvent.pointerMove(window, { clientY: 500 })
  expect(heights()).toEqual([])
})

test('Should resize the panel with the arrow keys', async () => {
  const { heights, user } = setup({ open: 'news', height: 200 })
  screen.getByRole('separator', { name: 'Panel height' }).focus()
  await user.keyboard('{ArrowUp}{ArrowDown}')
  expect(heights()).toEqual([216, 184])
})

test('Should start the resizing from the natural height of the panel while it has none stored', async () => {
  const { heights, user } = setup({ open: 'news' })
  const edge = screen.getByRole('separator', { name: 'Panel height' })
  expect(edge.hasAttribute('aria-valuenow')).toBe(false)
  edge.focus()
  await user.keyboard('{ArrowUp}')
  expect(heights()).toEqual([96])
})

test('Should write the bar in Spanish', () => {
  setup({ open: 'news', marks: { position: true, notes: true } }, 'es')
  expect(screen.getByRole('tablist', { name: 'Paneles de la acción' })).toBeTruthy()
  expect(tabs().map((tab) => tab.getAttribute('aria-label'))).toEqual(['Posición en KO', 'Ficha de la empresa KO', 'Noticias de KO', 'Notas de KO'])
  expect(screen.getByRole('img', { name: 'Tienes una posición' })).toBeTruthy()
  expect(screen.getByRole('img', { name: 'Tiene una nota' })).toBeTruthy()
  expect(screen.getByRole('separator', { name: 'Alto del panel' })).toBeTruthy()
})
