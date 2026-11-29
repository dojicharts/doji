import { useCallback, useEffect, useState } from 'react'
import { type GoogleApi, type GoogleStatus, googleApi } from '../api/client'

const CHECK_MS = 60_000
const ASKING_CHECK_MS = 10_000
const NOTICE = 'Google Drive differs. Choose in Settings.'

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
export const useDriveQuestion = (replaced: number, onAsking?: () => void, api: Pick<GoogleApi, 'status'> = googleApi) => {
  const [asking, setAsking] = useState(false)
  const told = useCallback((status: GoogleStatus) => setAsking(status.sync === 'choose'), [])

  useEffect(() => {
    let active = true
    const check = () => {
      api
        .status()
        .then((status) => {
          if (active) told(status)
        })
        .catch(() => undefined)
    }
    check()
    const timer = setInterval(
      () => {
        if (document.visibilityState === 'visible') check()
      },
      asking ? ASKING_CHECK_MS : CHECK_MS,
    )
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [api, replaced, asking, told])

  useEffect(() => {
    if (asking) onAsking?.()
  }, [asking, onAsking])

  return { notice: asking ? NOTICE : null, asking, told }
}
