import { describe, expect, test } from 'vitest'
import { themeUi } from '../shared/themeUi'
import { type GoogleErrorKind, googleError } from './googleAuth'
import { type SignInResult, donePathOf, failedResultOf, googleReturnPage, signInResultIn } from './googleReturnPage'

const EMAIL = 'ana@example.com'

const CARDS: [SignInResult, string, string, string][] = [
  ['ok', 'Signed in to Google Drive', `doji will keep your settings in your Drive as ${EMAIL}.`, 'up'],
  [
    'denied',
    'Sign-in cancelled',
    "You didn't give doji access to Google Drive. Nothing changed; doji keeps working on this computer.",
    'down',
  ],
  ['expired', 'This sign-in link has expired', 'Links last 10 minutes and work once. Start again from doji.', 'gold'],
  ['offline', "Couldn't reach Google", 'Check your internet connection and try again from doji.', 'muted'],
  [
    'unavailable',
    "Google didn't finish the sign-in",
    'Something went wrong on the way back from Google. Try again from doji.',
    'muted',
  ],
]

const pageOf = (result: SignInResult) => googleReturnPage({ result, theme: 'doji', email: EMAIL, language: 'en' })

describe.each(CARDS)('the %s card', (result, title, text, colour) => {
  test('Should say what happened', () => {
    const page = pageOf(result)
    expect(page).toContain(`<title>${title} · doji</title>`)
    expect(page).toContain(`<h1>${title}</h1>`)
    expect(page).toContain(`<p>${text}</p>`)
  })

  test('Should give its icon its colour', () => {
    expect(pageOf(result)).toContain(`--glyph: var(--${colour});`)
  })

  test('Should hold one way out, back to doji, and run or load nothing', () => {
    const page = pageOf(result)
    expect(page.match(/<a /g)).toHaveLength(1)
    expect(page).toContain('<a href="/">Back to doji</a>')
    expect(page).not.toMatch(/<script|<link|<img|<button|<form|src=|url\(|https?:|@import/)
  })
})

test('Should tell to close the tab instead of linking back when asked', () => {
  CARDS.forEach(([result, title]) => {
    const page = googleReturnPage({ result, theme: 'doji', email: EMAIL, language: 'en', linkBack: false })
    expect(page).toContain(`<h1>${title}</h1>`)
    expect(page).toContain('<p class="foot">You can close this tab.</p>')
    expect(page).not.toMatch(/<a |href=|Back to doji/)
  })
  expect(pageOf('ok')).not.toContain('You can close this tab.')
})

test('Should draw each result with an icon of its own', () => {
  const icons = CARDS.map(([result]) => /<div class="glyph">(<svg.*?<\/svg>)<\/div>/.exec(pageOf(result))?.[1])
  expect(new Set(icons).size).toBe(CARDS.length)
  icons.forEach((icon) => expect(icon).toContain('aria-hidden="true"'))
})

test('Should be a document in English that fits a phone', () => {
  const page = pageOf('denied')
  expect(page.startsWith('<!doctype html>')).toBe(true)
  expect(page).toContain('<html lang="en">')
  expect(page).toContain('<meta charset="utf-8">')
  expect(page).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">')
  expect(page).toContain('<main>')
})

test('Should let the button of a narrow screen take its width, however narrow', () => {
  const narrow = /@media \(max-width: 600px\) \{(.*)\}/.exec(pageOf('denied'))?.[1]
  expect(narrow).toContain('a { width: 100%; min-width: 0; }')
})

const variablesOf = (name: keyof typeof themeUi): string[] => {
  const ui = themeUi[name]
  return [
    `--bg: ${ui.bg};`,
    `--popup: ${ui.popup};`,
    `--border: ${ui.border};`,
    `--text: ${ui.text};`,
    `--muted: ${ui.textMuted};`,
    `--accent: ${ui.accent};`,
    `--on-accent: ${ui.onAccent};`,
    `--up: ${ui.up};`,
    `--down: ${ui.down};`,
    `--gold: ${ui.preMarket};`,
    `--shadow: ${ui.shadow};`,
  ]
}

test.each([
  ['doji', 'dark'],
  ['midnight', 'dark'],
  ['light', 'light'],
  ['dracula', 'dark'],
  ['catppuccin', 'dark'],
  ['oneDarkPro', 'dark'],
  ['tokyoNight', 'dark'],
  ['gruvbox', 'dark'],
  ['nord', 'dark'],
  ['solarized', 'light'],
] as const)('Should look like the %s theme', (theme, scheme) => {
  const page = googleReturnPage({ result: 'offline', theme, email: null, language: 'en' })
  variablesOf(theme).forEach((variable) => expect(page).toContain(variable))
  expect(page).toContain(`<meta name="color-scheme" content="${scheme}">`)
  expect(page).not.toContain('prefers-color-scheme')
  expect(page.match(/--bg:/g)).toHaveLength(1)
})

test('Should follow the system between the light and the doji theme when it knows of no theme', () => {
  const page = googleReturnPage({ result: 'offline', theme: null, email: null, language: 'en' })
  const [light, dark] = page.split('@media (prefers-color-scheme: dark)')
  variablesOf('light').forEach((variable) => expect(light).toContain(variable))
  variablesOf('doji').forEach((variable) => expect(dark).toContain(variable))
  expect(page).toContain('<meta name="color-scheme" content="light dark">')
})

test('Should write an email as text, whatever it holds', () => {
  const page = googleReturnPage({ result: 'ok', theme: 'doji', email: `<img src=x>"'&@example.com`, language: 'en' })
  expect(page).toContain('<p>doji will keep your settings in your Drive as &lt;img src=x&gt;&quot;&#39;&amp;@example.com.</p>')
  expect(page).not.toContain('<img')
})

test('Should name no account on a success it knows no email of', () => {
  const page = googleReturnPage({ result: 'ok', theme: 'doji', email: null, language: 'en' })
  expect(page).toContain('<p>doji will keep your settings in your Drive.</p>')
})

test('Should say nothing of an account on a failure', () => {
  CARDS.slice(1).forEach(([result]) => expect(pageOf(result)).not.toContain(EMAIL))
})

test('Should know the five results and nothing else', () => {
  expect(CARDS.map(([result]) => signInResultIn(result))).toEqual(CARDS.map(([result]) => result))
  const others = [null, '', 'OK', 'ok ', 'done', 'constructor', 'toString', '__proto__', 'hasOwnProperty']
  expect(others.map(signInResultIn)).toEqual(others.map(() => null))
})

test.each([
  ['invalid_state', 'expired'],
  ['denied', 'denied'],
  ['offline', 'offline'],
  ['unavailable', 'unavailable'],
  ['not_configured', 'unavailable'],
  ['expired', 'unavailable'],
] as [GoogleErrorKind, SignInResult][])('Should tell a %s failure as %s', (kind, result) => {
  expect(failedResultOf(googleError(kind))).toBe(result)
})

test('Should tell any other failure as Google not finishing', () => {
  const others: unknown[] = [new Error('disk full'), Object.assign(new Error('denied'), { kind: 'denied' }), 'offline', undefined]
  expect(others.map(failedResultOf)).toEqual(others.map(() => 'unavailable'))
})

test('Should give each result an address that holds nothing of Google', () => {
  expect(CARDS.map(([result]) => donePathOf(result))).toEqual([
    '/oauth/google/done?result=ok',
    '/oauth/google/done?result=denied',
    '/oauth/google/done?result=expired',
    '/oauth/google/done?result=offline',
    '/oauth/google/done?result=unavailable',
  ])
})

test('Should write the page in Spanish, with its language in the document', () => {
  const page = googleReturnPage({ result: 'ok', theme: 'doji', email: EMAIL, language: 'es' })
  expect(page).toContain('<html lang="es">')
  expect(page).toContain('<h1>Has entrado en Google Drive</h1>')
  expect(page).toContain(`<p>doji guardará tus ajustes en tu Drive como ${EMAIL}.</p>`)
  expect(page).toContain('<a href="/">Volver a doji</a>')
  expect(googleReturnPage({ result: 'denied', theme: 'doji', email: null, language: 'es', linkBack: false })).toContain(
    '<p class="foot">Puedes cerrar esta pestaña.</p>',
  )
})

test('Should say in English which language the document is in', () => {
  expect(pageOf('denied')).toContain('<html lang="en">')
})
