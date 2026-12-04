// The page Google sends the browser back to: what became of the sign-in, looking like doji, with one way back. It is a
// whole document that loads and runs nothing, as docs/diseno/entrar-con-google/vuelta.html draws it.
import type { Language } from '../shared/i18n/languages'
import { type MessageKey, translator } from '../shared/i18n/translate'
import { type ThemeUi, themeUi } from '../shared/themeUi'
import type { ThemeName } from '../shared/types'
import { isGoogleError } from './googleAuth'
import { GOOGLE_DONE_PATH } from './googleClient'

export type SignInResult = 'ok' | 'denied' | 'expired' | 'offline' | 'unavailable'

type Card = { title: MessageKey; text: MessageKey; colour: 'up' | 'down' | 'gold' | 'muted'; icon: string }

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

const escaped = (text: string): string => text.replace(/[&<>"']/g, (character) => ENTITIES[character])

const CARDS: Record<SignInResult, Card> = {
  ok: {
    title: 'googleReturn.ok.title',
    text: 'googleReturn.ok.text',
    colour: 'up',
    icon: '<path d="M6 13.5l4.8 4.8L20 8"/>',
  },
  denied: {
    title: 'googleReturn.denied.title',
    text: 'googleReturn.denied.text',
    colour: 'down',
    icon: '<path d="M7.5 7.5l11 11M18.5 7.5l-11 11"/>',
  },
  expired: {
    title: 'googleReturn.expired.title',
    text: 'googleReturn.expired.text',
    colour: 'gold',
    icon: '<circle cx="13" cy="13" r="8.5"/><path d="M13 8v5.5l3.5 2"/>',
  },
  offline: {
    title: 'googleReturn.offline.title',
    text: 'googleReturn.offline.text',
    colour: 'muted',
    icon: '<path d="M7.5 19.5h10a4.4 4.4 0 0 0 .6-8.7A6 6 0 0 0 6.6 10 4.8 4.8 0 0 0 7.5 19.5z"/><path d="M4.5 4.5l17 17"/>',
  },
  unavailable: {
    title: 'googleReturn.unavailable.title',
    text: 'googleReturn.unavailable.text',
    colour: 'muted',
    icon: '<circle cx="13" cy="13" r="8.5"/><path d="M13 8.5v5.5M13 17.4h.01"/>',
  },
}

// Drawn in the page, which may load no image.
const LOGO = [
  '<svg width="34" height="34" viewBox="0 0 32 32" aria-hidden="true">',
  '<rect x="0" y="0" width="32" height="32" rx="8" fill="#7C5CFF"/>',
  '<rect x="7.2" y="5" width="1.6" height="16" rx="0.8" fill="#FFFFFF" fill-opacity="0.6"/>',
  '<rect x="5" y="7.5" width="6" height="10" rx="1.4" fill="#FFFFFF" fill-opacity="0.6"/>',
  '<rect x="15.2" y="11" width="1.6" height="16" rx="0.8" fill="#FFFFFF"/>',
  '<rect x="11.5" y="17.6" width="9" height="2.8" rx="1.4" fill="#FFFFFF"/>',
  '<rect x="23.2" y="6" width="1.6" height="16" rx="0.8" fill="#FFFFFF" fill-opacity="0.6"/>',
  '<rect x="21" y="8.5" width="6" height="10" rx="1.4" fill="#FFFFFF" fill-opacity="0.6"/>',
  '</svg>',
].join('')

export const signInResultIn = (text: string | null): SignInResult | null =>
  text !== null && Object.hasOwn(CARDS, text) ? (text as SignInResult) : null

export const failedResultOf = (error: unknown): Exclude<SignInResult, 'ok'> => {
  const kind = isGoogleError(error) ? error.kind : null
  // A return that matches no attempt: too old, used already, made up, or signed out of since.
  if (kind === 'invalid_state') return 'expired'
  return kind === 'denied' || kind === 'offline' ? kind : 'unavailable'
}

export const donePathOf = (result: SignInResult): string => `${GOOGLE_DONE_PATH}?result=${result}`

const variablesOf = (ui: ThemeUi): string =>
  [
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
  ].join(' ')

// Without a theme to follow, what the system asks for decides between the light one and doji's own.
const coloursOf = (theme: ThemeName | null): string[] =>
  theme === null
    ? [`:root { ${variablesOf(themeUi.light)} }`, `@media (prefers-color-scheme: dark) { :root { ${variablesOf(themeUi.doji)} } }`]
    : [`:root { ${variablesOf(themeUi[theme])} }`]

const schemeOf = (theme: ThemeName | null): string => {
  if (theme === null) return 'light dark'
  return theme === 'light' ? 'light' : 'dark'
}

const LAYOUT = [
  '*, *::before, *::after { box-sizing: border-box; }',
  'body { display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px 16px;',
  `  background: var(--bg); color: var(--text); font-family: ${themeUi.doji.font}; font-size: 13px;`,
  '  -webkit-font-smoothing: antialiased; }',
  'main { width: 100%; max-width: 380px; padding: 28px 28px 52px; text-align: center; background: var(--popup);',
  '  border: 1px solid var(--border); border-radius: 12px; box-shadow: 0 2px 8px var(--shadow); }',
  '.brand { display: flex; align-items: center; justify-content: center; gap: 10px; margin: 0 0 18px; font-size: 18px; font-weight: 600; }',
  '.glyph { display: inline-flex; align-items: center; justify-content: center; width: 52px; height: 52px; border-radius: 50%;',
  '  color: var(--glyph); background: color-mix(in srgb, var(--glyph) 16%, transparent); }',
  'h1 { margin: 14px 0 6px; font-size: 20px; line-height: 1.25; }',
  'p { margin: 0 0 20px; color: var(--muted); font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }',
  'a { display: inline-flex; align-items: center; justify-content: center; height: 40px; min-width: 160px; padding: 0 22px;',
  '  border-radius: 6px; background: var(--accent); color: var(--on-accent); font-size: 14px; text-decoration: none; }',
  // The ring has the button's own colour: inside it, nobody would see it.
  'a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }',
  '.foot { margin: 0; color: var(--muted); font-size: 12px; }',
  'main.no-link { padding-bottom: 28px; }',
  '@media (max-width: 600px) { body { padding: 20px 12px; } a { width: 100%; min-width: 0; } }',
]

type ReturnPageOptions = {
  result: SignInResult
  theme: ThemeName | null
  email: string | null
  language: Language
  linkBack?: boolean
}

export const googleReturnPage = ({ result, theme, email, language, linkBack = true }: ReturnPageOptions): string => {
  const card = CARDS[result]
  const { colour, icon } = card
  const t = translator(language)
  const title = t(card.title)
  const text = result === 'ok' && email !== null ? t('googleReturn.ok.textAs', { email: escaped(email) }) : t(card.text)
  return [
    '<!doctype html>',
    `<html lang="${language}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta name="color-scheme" content="${schemeOf(theme)}">`,
    `<title>${title} · doji</title>`,
    '<style>',
    ...coloursOf(theme),
    ...LAYOUT,
    `.glyph { --glyph: var(--${colour}); }`,
    '</style>',
    '</head>',
    '<body>',
    `<main${linkBack ? '' : ' class="no-link"'}>`,
    `<div class="brand">${LOGO}<span>doji</span></div>`,
    `<div class="glyph"><svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg></div>`,
    `<h1>${title}</h1>`,
    `<p>${text}</p>`,
    linkBack ? `<a href="/">${t('googleReturn.back')}</a>` : `<p class="foot">${t('googleReturn.close')}</p>`,
    '</main>',
    '</body>',
    '</html>',
  ].join('\n')
}
