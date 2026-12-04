import { describe, expect, test } from 'vitest'
import { translator } from '../../shared/i18n/translate'
import type { GoogleStatus } from '../api/client'
import { type DriveNews, driveLook, initialOf, newsText } from './driveLook'

const t = translator('en')
const NOW = new Date('2026-11-27T14:34:00').getTime()
const ago = (ms: number): string => new Date(NOW - ms).toISOString()
const MINUTE = 60_000

const SIGNED_OUT: GoogleStatus = {
  configured: true,
  email: null,
  sync: 'signedOut',
  signInUrl: null,
  lastSyncAt: null,
  choice: null,
  replacedRev: null,
  replaced: null,
  replacedAt: null,
  otherDoji: null,
}
const as = (sync: GoogleStatus['sync'], over: Partial<GoogleStatus> = {}): GoogleStatus => ({
  ...SIGNED_OUT,
  email: 'ana@example.com',
  sync,
  lastSyncAt: ago(2 * MINUTE),
  ...over,
})
const NEWS: DriveNews = { rev: 5, how: 'copy', refused: false, at: ago(2 * MINUTE) }

test.each([
  ['nothing is known yet', null],
  ['signing in is not configured', { ...SIGNED_OUT, configured: false }],
])('Should show no control while %s', (_name, status) => {
  expect(driveLook(t, status, null, NOW)).toEqual({ look: 'none', mark: null, word: null, label: '', line: null, since: null })
})

test.each([
  ['nobody is signed in', SIGNED_OUT],
  ['a sign-in was left unfinished', { ...SIGNED_OUT, sync: 'waiting' as const, signInUrl: 'https://accounts.example/sign-in' }],
])('Should offer to sign in while %s', (_name, status) => {
  expect(driveLook(t, status, null, NOW)).toEqual({ look: 'signIn', mark: null, word: null, label: 'Sign in with Google', line: null, since: null })
})

test('Should say it is signing in while doji ends the return from Google', () => {
  expect(driveLook(t, { ...SIGNED_OUT, sync: 'waiting' }, null, NOW)).toEqual({
    look: 'signingIn',
    mark: null,
    word: 'Signing in to Drive…',
    label: 'Google Drive: signing in',
    line: null,
    since: null,
  })
})

test.each([
  ['expired', 'error', 'Drive sign-in expired', 'sign-in expired', 'Signed out by Google', null],
  ['choose', 'error', 'Drive not syncing', 'choose which settings to keep', 'Not syncing', null],
  ['failed', 'error', 'Drive not syncing', 'not syncing', 'Not syncing', null],
  ['held', 'error', 'Drive not syncing', 'not syncing', 'Not syncing', null],
  ['offline', 'offline', 'Drive offline', 'offline', 'Offline', null],
  ['syncing', 'syncing', null, 'syncing', 'Syncing…', null],
  ['idle', 'synced', null, 'synced', 'Synced', '2 min ago'],
] as const)('Should show the account as %s', (sync, mark, word, said, line, since) => {
  expect(driveLook(t, as(sync), null, NOW)).toEqual({ look: 'account', mark, word, label: `Google Drive: ${said}, ana@example.com`, line, since })
})

test.each([
  ['copy', 'Settings replaced by Drive', 'settings replaced', 'Settings replaced'],
  ['restored', 'Settings replaced by Drive', 'settings replaced', 'Settings replaced'],
  ['merge', 'Settings merged with Drive', 'settings merged', 'Settings merged'],
] as const)('Should show unseen news of a %s in place of a healthy state', (how, word, said, line) => {
  for (const sync of ['idle', 'syncing', 'offline'] as const) {
    expect(driveLook(t, as(sync), { ...NEWS, how }, NOW)).toEqual({
      look: 'account',
      mark: 'replaced',
      word,
      label: `Google Drive: ${said}, ana@example.com`,
      line,
      since: null,
    })
  }
})

test.each(['expired', 'choose', 'failed', 'held'] as const)('Should keep showing that Drive is %s over any news', (sync) => {
  expect(driveLook(t, as(sync), NEWS, NOW)).toEqual(driveLook(t, as(sync), null, NOW))
})

test.each([
  [ago(30_000), 'Synced', 'just now'],
  [ago(-5_000), 'Synced', 'just now'],
  [ago(MINUTE), 'Synced', '1 min ago'],
  [ago(59 * MINUTE + 59_000), 'Synced', '59 min ago'],
  [null, 'Not synced yet', null],
])('Should say how long ago it synced (%#)', (lastSyncAt, line, since) => {
  expect(driveLook(t, as('idle', { lastSyncAt }), null, NOW)).toMatchObject({ line, since })
})

test('Should give the date and time of a sync an hour old or more', () => {
  expect(driveLook(t, as('idle', { lastSyncAt: '2026-11-27T13:05:00' }), null, NOW).since).toMatch(/^Nov 27, 2026, 1:05\sPM$/)
})

describe('the sentence of the news', () => {
  const today = '2026-11-27T14:32:00'
  const BACKUP = 'Your previous copy is kept as a backup.'
  const LOST = 'Your last change could not be saved.'

  test.each([
    ['copy', 'Your settings were replaced by the copy in Google Drive'],
    ['merge', 'Your settings were merged with the changes in Google Drive'],
    ['restored', 'Unreadable settings were replaced by the copy in Google Drive'],
  ] as const)('Should tell of a %s, with the time and what was kept or lost', (how, start) => {
    const news = { ...NEWS, how, at: today }
    expect(newsText(t, news, NOW).replace(/\s/g, ' ')).toBe(`${start} at 2:32 PM. ${BACKUP}`)
    expect(newsText(t, { ...news, refused: true }, NOW).replace(/\s/g, ' ')).toBe(`${start} at 2:32 PM. ${LOST}`)
  })

  test('Should give the date too when it was not today', () => {
    expect(newsText(t, { ...NEWS, at: '2026-11-26T14:32:00' }, NOW).replace(/\s/g, ' ')).toBe(
      `Your settings were replaced by the copy in Google Drive at Nov 26, 2026, 2:32 PM. ${BACKUP}`,
    )
  })

  test('Should leave the time out when it is not known', () => {
    expect(newsText(t, { ...NEWS, at: null }, NOW)).toBe(`Your settings were replaced by the copy in Google Drive. ${BACKUP}`)
  })
})

test('Should say in Spanish how Drive stands', () => {
  const es = translator('es')
  expect(driveLook(es, SIGNED_OUT, null, NOW)).toMatchObject({ look: 'signIn', label: 'Entrar con Google' })
  expect(driveLook(es, as('idle', { lastSyncAt: ago(5 * MINUTE) }), null, NOW)).toMatchObject({
    label: 'Google Drive: sincronizado, ana@example.com',
    line: 'Sincronizado',
    since: 'hace 5 min',
  })
  expect(driveLook(es, as('offline'), null, NOW)).toMatchObject({ word: 'Drive sin conexión', line: 'Sin conexión' })
})

test('Should say in Spanish what Drive did to the settings, with the date in Spanish', () => {
  const es = translator('es')
  expect(newsText(es, { ...NEWS, at: '2026-11-27T14:32:00' }, NOW)).toBe(
    'Tus ajustes se han reemplazado por la copia de Google Drive a las 14:32. Tu copia anterior se guarda como reserva.',
  )
  expect(newsText(es, { ...NEWS, at: '2026-11-26T14:32:00', refused: true }, NOW).replace(/\s/g, ' ')).toBe(
    'Tus ajustes se han reemplazado por la copia de Google Drive el 26 nov 2026, 14:32. Tu último cambio no se ha podido guardar.',
  )
})

test('Should show the first letter of the account in upper case', () => {
  expect([initialOf('ana@example.com'), initialOf('Zoe@example.com'), initialOf('4you@example.com')]).toEqual(['A', 'Z', '4'])
})
