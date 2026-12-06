import { expect, test } from 'vitest'
import { clampPanelHeight, NO_PANELS, PANEL_MIN_HEIGHT, readPanels, togglePanel } from './panelTabs'

test('Should start with everything folded when nothing was kept', () => {
  expect(readPanels(null)).toEqual(NO_PANELS)
})

test('Should read what was kept', () => {
  expect(readPanels('{"open":"news","heights":{"news":240,"notes":120}}')).toEqual({ open: 'news', heights: { news: 240, notes: 120 } })
})

test('Should fold everything when what was kept is not readable', () => {
  expect(readPanels('{oops')).toEqual(NO_PANELS)
  expect(readPanels('null')).toEqual(NO_PANELS)
  expect(readPanels('7')).toEqual(NO_PANELS)
  expect(readPanels('"news"')).toEqual(NO_PANELS)
})

test('Should ignore a tab that does not exist and a tab that is not a text', () => {
  expect(readPanels('{"open":"charts","heights":{"charts":200,"news":150}}')).toEqual({ open: null, heights: { news: 150 } })
  expect(readPanels('{"open":3}').open).toBeNull()
  expect(readPanels('{"open":null,"heights":7}')).toEqual(NO_PANELS)
})

test('Should drop the heights that are not numbers and bring the others into range', () => {
  const read = readPanels('{"heights":{"position":"tall","company":null,"news":5,"notes":99999}}')
  expect(read.heights).toEqual({ news: PANEL_MIN_HEIGHT, notes: 2000 })
})

test('Should open a tab, change to another and fold the open one', () => {
  const opened = togglePanel(NO_PANELS, 'company')
  expect(opened.open).toBe('company')
  const changed = togglePanel(opened, 'news')
  expect(changed.open).toBe('news')
  expect(togglePanel(changed, 'news').open).toBeNull()
})

test('Should keep the heights while opening and folding', () => {
  expect(togglePanel({ open: null, heights: { news: 200 } }, 'news')).toEqual({ open: 'news', heights: { news: 200 } })
})

test('Should keep a height between the least and the most allowed', () => {
  expect(clampPanelHeight(10, 500)).toBe(PANEL_MIN_HEIGHT)
  expect(clampPanelHeight(900, 500)).toBe(500)
  expect(clampPanelHeight(200.4, 500)).toBe(200)
  expect(clampPanelHeight(300, 20)).toBe(PANEL_MIN_HEIGHT)
})
