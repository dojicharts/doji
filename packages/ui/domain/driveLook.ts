// How the top bar and the menu of the account show the way Google Drive stands.
import type { GoogleStatus, Replaced } from '../api/client'
import { dateText } from './driveText'

// A change that Google Drive made to the settings, not seen yet. `refused`: a change made here was lost to it.
export type DriveNews = { rev: number; how: Replaced; refused: boolean; at: string | null }

// Each has a shape of its own besides a colour.
export type DriveMark = 'synced' | 'syncing' | 'offline' | 'error' | 'replaced'

export type DriveLook = {
  look: 'none' | 'signIn' | 'signingIn' | 'account'
  mark: DriveMark | null
  // Said in the bar, beside its icons, on a wide screen.
  word: string | null
  // The name of the control.
  label: string
  // The line under the email in the menu, and how long ago it was, which moves on by itself.
  line: string | null
  since: string | null
}

const NOTHING = { mark: null, word: null, label: '', line: null, since: null }

const MINUTE = 60_000

const since = (iso: string, now: number): string => {
  const minutes = Math.floor((now - Date.parse(iso)) / MINUTE)
  if (minutes < 1) return 'just now'
  return minutes < 60 ? `${minutes} min ago` : dateText(iso)
}

export const driveLook = (status: GoogleStatus | null, news: DriveNews | null, now: number = Date.now()): DriveLook => {
  if (!status?.configured) return { ...NOTHING, look: 'none' }
  const { sync, email, lastSyncAt, signInUrl } = status
  // A sign-in left unfinished does not show in the bar: it would stay there for as long as it lasts.
  if (sync === 'signedOut' || (sync === 'waiting' && signInUrl)) return { ...NOTHING, look: 'signIn', label: 'Sign in with Google' }
  if (sync === 'waiting') return { ...NOTHING, look: 'signingIn', word: 'Signing in to Drive…', label: 'Google Drive: signing in' }

  const account = (mark: DriveMark, word: string | null, said: string, line: string, ago: string | null = null): DriveLook => ({
    look: 'account',
    mark,
    word,
    label: `Google Drive: ${said}, ${email}`,
    line,
    since: ago,
  })
  if (sync === 'expired') return account('error', 'Drive sign-in expired', 'sign-in expired', 'Signed out by Google')
  if (sync === 'choose') return account('error', 'Drive not syncing', 'choose which settings to keep', 'Not syncing')
  if (sync === 'failed' || sync === 'held') return account('error', 'Drive not syncing', 'not syncing', 'Not syncing')
  // News last until seen, so they go before what ends by itself.
  if (news) {
    const done = news.how === 'merge' ? 'merged' : 'replaced'
    return account('replaced', `Settings ${done} ${done === 'merged' ? 'with' : 'by'} Drive`, `settings ${done}`, `Settings ${done}`)
  }
  if (sync === 'offline') return account('offline', 'Drive offline', 'offline', 'Offline')
  if (sync === 'syncing') return account('syncing', null, 'syncing', 'Syncing…')
  if (!lastSyncAt) return account('synced', null, 'synced', 'Not synced yet')
  return account('synced', null, 'synced', 'Synced', since(lastSyncAt, now))
}

const DONE: Record<Replaced, string> = {
  copy: 'Your settings were replaced by the copy in Google Drive',
  merge: 'Your settings were merged with the changes in Google Drive',
  restored: 'Unreadable settings were replaced by the copy in Google Drive',
}

// The time alone for what happened today, and the date with it for what did not.
const timeText = (iso: string, now: number): string =>
  new Date(iso).toDateString() === new Date(now).toDateString()
    ? new Date(iso).toLocaleTimeString('en-US', { timeStyle: 'short' })
    : dateText(iso)

export const newsText = ({ how, refused, at }: DriveNews, now: number = Date.now()): string => {
  const when = at ? ` at ${timeText(at, now)}` : ''
  // A change that was refused was written nowhere, so no copy of it is promised.
  const kept = refused ? 'Your last change could not be saved.' : 'Your previous copy is kept as a backup.'
  return `${DONE[how]}${when}. ${kept}`
}

export const initialOf = (email: string): string => email.charAt(0).toUpperCase()
