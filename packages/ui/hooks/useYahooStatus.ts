import { useEffect, useRef, useState } from 'react'
import type { YahooStatus } from '../../shared/backupSources'
import { useDoji } from '../api/DojiContext'

const REFRESH_MS = 15_000

export const useYahooStatus = (fetchStatus?: () => Promise<YahooStatus>, refreshMs = REFRESH_MS): YahooStatus | null => {
  const doji = useDoji()
  const ask = fetchStatus ?? doji.getYahooStatus
  const [status, setStatus] = useState<YahooStatus | null>(null)
  const fetchRef = useRef(ask)

  useEffect(() => {
    fetchRef.current = ask
  }, [ask])

  useEffect(() => {
    let active = true
    let unanswered = false
    const check = () => {
      if (unanswered) return
      unanswered = true
      fetchRef
        .current()
        .then((loaded) => {
          if (active) setStatus((current) => (current?.answering === loaded.answering && current.backup === loaded.backup ? current : loaded))
        })
        .catch(() => undefined)
        .finally(() => {
          unanswered = false
        })
    }
    const checkIfSeen = () => {
      if (document.visibilityState === 'visible') check()
    }
    check()
    const timer = setInterval(checkIfSeen, refreshMs)
    document.addEventListener('visibilitychange', checkIfSeen)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', checkIfSeen)
    }
  }, [refreshMs])

  return status
}
