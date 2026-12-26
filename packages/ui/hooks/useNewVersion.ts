import { useCallback, useEffect, useRef, useState } from 'react'
import { useDoji } from '../api/DojiContext'

// The new version of the desktop app that waits for a restart. Dismissing it lasts until doji starts again, so it
// is not part of the settings.
export const useNewVersion = () => {
  const updates = useDoji().desktop?.updates
  const [waiting, setWaiting] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [restarting, setRestarting] = useState(false)
  const asked = useRef(false)

  useEffect(() => {
    if (!updates) return undefined
    let active = true
    const ask = () => {
      updates.waiting().then(
        (version) => {
          if (active) setWaiting(version)
        },
        () => undefined,
      )
    }
    const stop = updates.onWaiting(ask)
    // A hidden window may have been asleep when the app said it.
    const askIfSeen = () => {
      if (document.visibilityState === 'visible') ask()
    }
    document.addEventListener('visibilitychange', askIfSeen)
    return () => {
      active = false
      stop()
      document.removeEventListener('visibilitychange', askIfSeen)
    }
  }, [updates])

  const restart = useCallback(() => {
    if (!updates || asked.current) return
    asked.current = true
    setRestarting(true)
    updates.restart().catch(() => {
      asked.current = false
      setRestarting(false)
    })
  }, [updates])

  const dismiss = useCallback(() => setDismissed(waiting), [waiting])

  return { version: waiting === dismissed ? null : waiting, restarting, restart, dismiss }
}
