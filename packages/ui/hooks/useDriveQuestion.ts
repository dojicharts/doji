import { useCallback, useEffect, useState } from 'react'
import type { GoogleApi, GoogleStatus } from '../api/client'
import { useDoji } from '../api/DojiContext'

const CHECK_MS = 60_000
const ASKING_CHECK_MS = 10_000
// While doji is at work with Drive, which can end in the question at any moment.
const WORKING_CHECK_MS = 1_000
const NOTICE = 'Google Drive differs. Choose in Settings.'

// Settings on their way to or from Drive, or a return from Google being dealt with. Both end soon, unlike a sign-in that
// waits for the person. doji opens in the middle of them after a sign-in.
const isWorking = ({ sync, signInUrl }: GoogleStatus): boolean => sync === 'syncing' || (sync === 'waiting' && !signInUrl)

const paceOf = (asking: boolean, working: boolean): number => {
  if (working) return WORKING_CHECK_MS
  return asking ? ASKING_CHECK_MS : CHECK_MS
}

// A change that was not saved is told first, and Google Drive's question before whatever else there is to tell.
export const shownNotice = (
  notice: string | null,
  unsaved: boolean,
  question: string | null,
  other: string | null,
): string | null => (unsaved ? notice : (question ?? notice ?? other))

// Nothing syncs while Google Drive's question waits, and Settings alone shows it: this says so on the screen. It asks
// again whenever the settings are reloaded, and learns from `told` what Settings is told. `onAsking` hears of each
// question as it comes up.
export const useDriveQuestion = (replaced: number, onAsking?: () => void, api?: Pick<GoogleApi, 'status'>) => {
  const doji = useDoji()
  const google = api ?? doji.google
  const [asking, setAsking] = useState(false)
  const [working, setWorking] = useState(false)
  const told = useCallback((status: GoogleStatus) => {
    setAsking(status.sync === 'choose')
    setWorking(isWorking(status))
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
        .then((status) => {
          if (active) told(status)
        })
        .catch(() => undefined)
        .finally(() => {
          unanswered = false
        })
    }
    check()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') check()
    }, paceOf(asking, working))
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [google, replaced, asking, working, told])

  useEffect(() => {
    if (asking) onAsking?.()
  }, [asking, onAsking])

  return { notice: asking ? NOTICE : null, asking, told }
}
