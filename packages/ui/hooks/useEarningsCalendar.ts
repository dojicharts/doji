import { useEffect, useRef, useState } from 'react'
import type { EarningsCalendarAnswer } from '../api/client'
import { useDoji } from '../api/DojiContext'

const NO_EARNINGS: EarningsCalendarAnswer['earnings'] = {}
const POLL_MS = 3000
const REFRESH_MS = 30 * 60_000

export const useEarningsCalendar = (
  symbols: string[],
  enabled: boolean,
  fetchCalendar?: (symbols: string[]) => Promise<EarningsCalendarAnswer>,
  pollMs = POLL_MS,
  refreshMs = REFRESH_MS,
): EarningsCalendarAnswer => {
  const doji = useDoji()
  const askCalendar = fetchCalendar ?? doji.getEarningsCalendar
  const [answer, setAnswer] = useState<(EarningsCalendarAnswer & { key: string }) | null>(null)
  const fetchRef = useRef(askCalendar)
  const key = [...new Set(symbols)].sort().join(',')

  useEffect(() => {
    fetchRef.current = askCalendar
  }, [askCalendar])

  useEffect(() => {
    if (!enabled || !key) return undefined
    let active = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const ask = () => {
      fetchRef
        .current(key.split(','))
        .then((next) => {
          if (!active) return
          setAnswer({ ...next, key })
          timer = setTimeout(ask, next.pending > 0 ? pollMs : refreshMs)
        })
        .catch(() => {
          if (active) timer = setTimeout(ask, pollMs)
        })
    }
    ask()
    return () => {
      active = false
      if (timer !== null) clearTimeout(timer)
    }
  }, [enabled, key, pollMs, refreshMs])

  const current = answer?.key === key ? answer : null
  const waiting = enabled && key ? key.split(',').length : 0
  return { earnings: current?.earnings ?? NO_EARNINGS, pending: current ? current.pending : waiting }
}
