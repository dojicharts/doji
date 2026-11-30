import { screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import * as LeftToolbarStyles from './components/LeftToolbar/styles'
import * as NotesStyles from './components/NotesPanel/styles'
import * as SearchStyles from './components/SymbolSearch/styles'
import * as TopBarStyles from './components/TopBar/styles'
import * as Styles from './styles'
import { renderWithTheme } from './test/render'

const styleOf = (testId: string) => getComputedStyle(screen.getByTestId(testId))

test('Should separate the areas with four-pixel bands of the grey of TradingView', () => {
  renderWithTheme(<Styles.Layout $listWidth={400} data-testid="layout" />)
  expect(styleOf('layout').getPropertyValue('gap')).toBe('4px')
  expect(styleOf('layout').backgroundColor).toBe('rgb(34, 34, 34)')
})

test('Should leave a thin row under the top bar for the market ticker only while it is shown', () => {
  renderWithTheme(
    <>
      <Styles.Layout $listWidth={400} $ticker data-testid="with" />
      <Styles.Layout $listWidth={400} $ticker={false} data-testid="without" />
    </>,
  )
  expect(styleOf('with').getPropertyValue('grid-template-rows')).toBe('38px 26px minmax(0px, 1fr)')
  expect(styleOf('with').getPropertyValue('grid-template-areas')).toContain('ticker ticker ticker')
  expect(styleOf('without').getPropertyValue('grid-template-rows')).toBe('38px minmax(0px, 1fr)')
  expect(styleOf('without').getPropertyValue('grid-template-areas')).not.toContain('ticker')
})

test('Should give the chart the whole width when the watchlist is folded', () => {
  renderWithTheme(<Styles.Layout $listWidth={400} $ticker $list={false} data-testid="folded" />)
  expect(styleOf('folded').getPropertyValue('grid-template-columns')).toBe('52px minmax(0px, 1fr)')
  expect(styleOf('folded').getPropertyValue('grid-template-areas')).toBe('"top top" "ticker ticker" "tools chart"')
})

test('Should paint everything around the chart black, like TradingView', () => {
  renderWithTheme(
    <>
      <TopBarStyles.Bar data-testid="top" />
      <LeftToolbarStyles.Bar data-testid="tools" />
      <Styles.List data-testid="list" />
    </>,
  )
  for (const area of ['top', 'tools', 'list']) {
    expect(styleOf(area).backgroundColor).toBe('rgb(0, 0, 0)')
    expect([styleOf(area).borderBottomStyle, styleOf(area).borderRightStyle, styleOf(area).borderLeftStyle]).toEqual(['none', 'none', 'none'])
  }
})

test('Should separate the notes from the watchlist with the same band', () => {
  renderWithTheme(<NotesStyles.Panel data-testid="notes" />)
  expect(styleOf('notes').borderTopWidth).toBe('4px')
  expect(styleOf('notes').borderTopColor).toBe('rgb(34, 34, 34)')
})

test('Should keep dialogs and menus on their own surface so they stand out from the black areas', () => {
  renderWithTheme(<SearchStyles.Dialog data-testid="dialog" />)
  expect(styleOf('dialog').backgroundColor).toBe('rgb(30, 34, 45)')
})

// What the style sheets say of an element in one of its states.
const ruleFor = (testId: string, state: string): CSSStyleDeclaration | undefined => {
  const classes = screen.getByTestId(testId).className.split(' ')
  return Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules) as CSSStyleRule[])
    .filter((rule) => classes.some((name) => rule.selectorText?.includes(`.${name}${state}`)))
    .map((rule) => rule.style)
    .at(-1)
}

test('Should draw the ring of the keyboard around an action button, outside its own colour', () => {
  renderWithTheme(<Styles.ActionButton data-testid="action" />)
  expect(ruleFor('action', ':focus-visible')?.getPropertyValue('outline-offset')).toBe('2px')
})

test('Should dim an action button while it works', () => {
  renderWithTheme(<Styles.ActionButton data-testid="busy" aria-disabled />)
  expect(styleOf('busy').opacity).toBe('0.5')
  expect(styleOf('busy').cursor).toBe('default')
})

test('Should tell a failure in the colour of danger', () => {
  renderWithTheme(
    <>
      <Styles.MessageText data-testid="plain" />
      <Styles.MessageText data-testid="failure" $danger />
    </>,
  )
  expect(styleOf('failure').color).toBe('rgb(242, 54, 69)')
  expect(styleOf('plain').color).not.toBe(styleOf('failure').color)
})

test('Should scroll a message that does not fit the window, without squeezing what it holds', () => {
  renderWithTheme(
    <Styles.ScrollingMessage data-testid="message">
      <Styles.ActionButton data-testid="inside" />
    </Styles.ScrollingMessage>,
  )
  expect(styleOf('message').overflow).toBe('auto')
  expect(styleOf('inside').flexShrink).toBe('0')
})
