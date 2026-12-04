// How the top bar and the menu of the account show the way Google Drive stands.
import type { Translate } from '../../shared/i18n/translate'
import type { GoogleStatus, Replaced } from '../api/client'
import { dateFormat } from '../i18n/formats'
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

const since = (t: Translate, iso: string, now: number): string => {
  const minutes = Math.floor((now - Date.parse(iso)) / MINUTE)
  if (minutes < 1) return t('drive.since.now')
  return minutes < 60 ? t('drive.since.minutes', { count: minutes }) : dateText(t, iso)
}

export const driveLook = (t: Translate, status: GoogleStatus | null, news: DriveNews | null, now: number = Date.now()): DriveLook => {
  if (!status?.configured) return { ...NOTHING, look: 'none' }
  const { sync, email, lastSyncAt, signInUrl } = status
  // A sign-in left unfinished does not show in the bar: it would stay there for as long as it lasts.
  if (sync === 'signedOut' || (sync === 'waiting' && signInUrl)) return { ...NOTHING, look: 'signIn', label: t('drive.signIn') }
  if (sync === 'waiting') {
    return { ...NOTHING, look: 'signingIn', word: t('drive.signingIn.word'), label: t('drive.signingIn.label') }
  }

  const account = (mark: DriveMark, word: string | null, label: string, line: string, ago: string | null = null): DriveLook => ({
    look: 'account',
    mark,
    word,
    label,
    line,
    since: ago,
  })
  const values = { email: email ?? '' }
  if (sync === 'expired') {
    return account('error', t('drive.expired.word'), t('drive.expired.label', values), t('drive.expired.line'))
  }
  if (sync === 'choose') {
    return account('error', t('drive.notSyncing.word'), t('drive.choose.label', values), t('drive.notSyncing.line'))
  }
  if (sync === 'failed' || sync === 'held') {
    return account('error', t('drive.notSyncing.word'), t('drive.notSyncing.label', values), t('drive.notSyncing.line'))
  }
  // News last until seen, so they go before what ends by itself.
  if (news) {
    const done = news.how === 'merge' ? 'merged' : 'replaced'
    return account('replaced', t(`drive.${done}.word`), t(`drive.${done}.label`, values), t(`drive.${done}.line`))
  }
  if (sync === 'offline') return account('offline', t('drive.offline.word'), t('drive.offline.label', values), t('drive.offline.line'))
  if (sync === 'syncing') return account('syncing', null, t('drive.syncing.label', values), t('drive.syncing.line'))
  if (!lastSyncAt) return account('synced', null, t('drive.synced.label', values), t('drive.neverSynced.line'))
  return account('synced', null, t('drive.synced.label', values), t('drive.synced.line'), since(t, lastSyncAt, now))
}

// The time alone for what happened today, and the date with it for what did not.
const whenText = (t: Translate, iso: string, now: number): string =>
  new Date(iso).toDateString() === new Date(now).toDateString()
    ? t('drive.news.atTime', { time: dateFormat(t.language, { timeStyle: 'short' }).format(new Date(iso)) })
    : t('drive.news.atDate', { time: dateText(t, iso) })

export const newsText = (t: Translate, { how, refused, at }: DriveNews, now: number = Date.now()): string => {
  const when = at ? whenText(t, at, now) : ''
  // A change that was refused was written nowhere, so no copy of it is promised.
  const kept = refused ? t('drive.news.notSaved') : t('drive.news.backup')
  return t(`drive.news.${how}`, { when, kept })
}

export const initialOf = (email: string): string => email.charAt(0).toUpperCase()
