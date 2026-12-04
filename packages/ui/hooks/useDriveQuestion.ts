import { useCallback, useEffect, useState } from 'react'
import type { GoogleApi, GoogleStatus } from '../api/client'
import { useDoji } from '../api/DojiContext'
import type { Message } from '../i18n/message'

const CHECK_MS = 60_000
const PENDING_CHECK_MS = 10_000
// While doji is at work with Drive, which can end in the question at any moment.
const WORKING_CHECK_MS = 1_000
const NOTICE: Message = { key: 'drive.differs' }

// Settings on their way to or from Drive, or a return from Google being dealt with. Both end soon, unlike a sign-in that
// waits for the person. doji opens in the middle of them after a sign-in.
const isWorking = ({ sync, signInUrl }: GoogleStatus): boolean => sync === 'syncing' || (sync === 'waiting' && !signInUrl)

// What is to end by itself or by an answer, and is worth showing soon after it does.
const isPending = ({ sync }: GoogleStatus): boolean => sync === 'choose' || sync === 'offline' || sync === 'failed'

const paceOf = (pending: boolean, working: boolean): number => {
  if (working) return WORKING_CHECK_MS
  return pending ? PENDING_CHECK_MS : CHECK_MS
}

// A change that was not saved is told first, and Google Drive's question before whatever else there is to tell.
export const shownNotice = (
  notice: Message | null,
  unsaved: boolean,
  question: Message | null,
  other: Message | null,
): Message | null => (unsaved ? notice : (question ?? notice ?? other))

// How Google Drive stands, for the top bar to show with its menus closed. Nothing syncs while its question waits: the
// notice says so where the bar shows no account. It asks again whenever the settings are reloaded, and learns from
// `told` what a panel of Google Drive is told. `onAsking` hears of each question as it comes up.
export const useDriveQuestion = (replaced: number, onAsking?: () => void, api?: Pick<GoogleApi, 'status'>) => {
  const doji = useDoji()
  const google = api ?? doji.google
  const onGoogleReturn = doji.desktop?.onGoogleReturn
  const [status, setStatus] = useState<GoogleStatus | null>(null)
  const asking = status?.sync === 'choose'
  const pending = status !== null && isPending(status)
  const working = status !== null && isWorking(status)
  // The same one while nothing changes, which most looks find: the page is not drawn again for them.
  const told = useCallback((next: GoogleStatus) => {
    setStatus((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
  }, [])

  useEffect(() => {
    let active = true
    let unanswered = false
    const check = () => {
      // Looks must not pile up on a doji slow to answer: a browser keeps only a few requests under way, saves among them.
      if (unanswered) return
      unanswered = true
      google
        .status()
        .then((loaded) => {
          if (active) told(loaded)
        })
        .catch(() => undefined)
        .finally(() => {
          unanswered = false
        })
    }
    check()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') check()
    }, paceOf(pending, working))
    const unlisten = onGoogleReturn?.(check)
    return () => {
      active = false
      clearInterval(timer)
      unlisten?.()
    }
  }, [google, replaced, pending, working, told, onGoogleReturn])

  useEffect(() => {
    if (asking) onAsking?.()
  }, [asking, onAsking])

  return { status, notice: asking ? NOTICE : null, asking, told }
}
