import { useCallback, useEffect, useMemo, useState } from 'react'
import type { GoogleStatus, Replaced } from '../api/client'
import type { DriveNews } from '../domain/driveLook'
import type { DriveReload } from '../state/useAppState'

// Kept in the browser, so that news not seen outlast the page.
const KEY = 'doji.driveNews'

type Stored = { rev: number; refused: boolean }

// `how` is null until doji says what Drive did at that revision. `live`: it happened in a page already open.
type News = Stored & { how: Replaced | null; at: string | null; live: boolean }

const stored = (): Stored | null => {
  try {
    const { rev, refused } = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {}
    return typeof rev === 'number' ? { rev, refused: refused === true } : null
  } catch {
    return null
  }
}

const store = (news: Stored | null): void => {
  try {
    if (news) localStorage.setItem(KEY, JSON.stringify(news))
    else localStorage.removeItem(KEY)
  } catch {
    return
  }
}

const untold = (news: Stored): News => ({ ...news, how: null, at: null, live: false })

// What Google Drive did to the settings and the person has not seen: a report of a reload makes news of it, and it
// lasts until `seen`. `toast`: it is also to be said at once.
export const useDriveNews = (status: GoogleStatus | null, report: DriveReload | null) => {
  const [news, setNews] = useState<News | null>(() => {
    const kept = stored()
    return kept && untold(kept)
  })

  const forget = useCallback(() => {
    setNews(null)
    store(null)
  }, [])

  useEffect(() => {
    if (!report) return
    const { rev, live } = report
    const before = stored()
    const refused = report.refused || (before?.rev === rev && before.refused)
    store({ rev, refused })
    setNews((current) => ({ ...(current?.rev === rev ? current : untold({ rev, refused })), refused, live }))
  }, [report])

  // Only a status that is new says that there is nothing left to tell: the one at hand when a reload is reported may
  // be from before it.
  useEffect(() => {
    if (status && (status.sync === 'signedOut' || status.replacedRev === null)) forget()
  }, [status, forget])

  const rev = news?.rev
  useEffect(() => {
    if (!status || rev === undefined || status.replacedRev !== rev) return
    const { replaced: how, replacedAt: at } = status
    setNews((current) => (!current || (current.how === how && current.at === at) ? current : { ...current, how, at }))
  }, [status, rev])

  useEffect(() => {
    const follow = (event: StorageEvent) => {
      if ((event.key === KEY || event.key === null) && !stored()) setNews(null)
    }
    window.addEventListener('storage', follow)
    return () => window.removeEventListener('storage', follow)
  }, [])

  const told = useMemo<DriveNews | null>(
    () => (news?.how ? { rev: news.rev, how: news.how, refused: news.refused, at: news.at } : null),
    [news?.rev, news?.how, news?.refused, news?.at],
  )

  return { news: told, toast: told !== null && news?.live === true, seen: forget }
}
