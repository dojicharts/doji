import { useCallback, useEffect, useRef, useState } from 'react'
import type { GoogleApi, GoogleStatus } from '../api/client'
import { useDoji } from '../api/DojiContext'

// Who has just signed in to Google, to say so as doji opens after the return from it.
export const useArrival = (api?: Pick<GoogleApi, 'arrival'>) => {
  const doji = useDoji()
  const google = api ?? doji.google
  const [email, setEmail] = useState<string | null>(null)
  // doji tells it once, and React runs the effects of a page twice while developing.
  const asked = useRef(false)

  useEffect(() => {
    if (asked.current) return
    asked.current = true
    google
      .arrival()
      .then((answer) => setEmail(answer.email))
      .catch(() => undefined)
  }, [google])

  const onGoogleReturn = doji.desktop?.onGoogleReturn
  useEffect(
    () =>
      onGoogleReturn?.(() => {
        google
          .arrival()
          .then((answer) => {
            if (answer.email) setEmail(answer.email)
          })
          .catch(() => undefined)
      }),
    [onGoogleReturn, google],
  )

  const dismiss = useCallback(() => setEmail(null), [])

  // What the app learns of Google Drive: once signed out, there is nothing left to say.
  const told = useCallback((status: GoogleStatus) => {
    if (status.sync === 'signedOut') setEmail(null)
  }, [])

  return { email, dismiss, told }
}
