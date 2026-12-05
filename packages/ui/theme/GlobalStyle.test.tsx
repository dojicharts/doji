import { renderToString } from 'react-dom/server'
import { ServerStyleSheet, ThemeProvider } from 'styled-components'
import { expect, test } from 'vitest'
import { GlobalStyle } from './GlobalStyle'
import { themes } from './tokens'

const stylesOf = (theme: typeof themes.midnight): string => {
  const sheet = new ServerStyleSheet()
  renderToString(
    sheet.collectStyles(
      <ThemeProvider theme={theme}>
        <GlobalStyle />
      </ThemeProvider>,
    ),
  )
  const css = sheet.getStyleTags()
  sheet.seal()
  return css
}

test('Should paint checkboxes and radios in the accent of the theme', () => {
  const accent = (theme: typeof themes.midnight) =>
    new RegExp(`input\\[type=['"]checkbox['"]\\],\\s*input\\[type=['"]radio['"]\\]\\s*\\{[^}]*accent-color:\\s*${theme.ui.accent}`, 'i')
  expect(stylesOf(themes.midnight)).toMatch(accent(themes.midnight))
  expect(stylesOf(themes.doji)).toMatch(accent(themes.doji))
})

test('Should set the text of the page in the body size of the scale', () => {
  expect(stylesOf(themes.midnight)).toMatch(/body\s*\{[^}]*font-size:\s*13px;\s*font-weight:\s*400/)
})
