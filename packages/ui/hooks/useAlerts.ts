import { useCallback, useEffect, useRef, useState } from 'react'
import { displaySymbol } from '../../shared/symbols'
import type { AlertEvent } from '../../shared/types'
import type { OpenAlerts } from '../api/client'
import { useDoji } from '../api/DojiContext'
import { formatPrice } from '../chart/format'

export type FiredNotice = { id: string; text: string; time: string }

type AlertsArgs = {
  notify?: (title: string, body: string) => void
  openAlerts?: OpenAlerts
  onFired?: () => void
}

const twoDigits = (value: number): string => String(value).padStart(2, '0')

const clockOf = (date: Date): string => `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`

export const notifyDesktop = (title: string, body: string): void => {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  try {
    new Notification(title, { body })
  } catch {
    return
  }
}

export const askToNotify = (): void => {
  if (typeof Notification === 'undefined' || Notification.permission !== 'default') return
  Notification.requestPermission().catch(() => undefined)
}

export const useAskToNotify = (): (() => void) => {
  const { desktop } = useDoji()
  return desktop ? () => undefined : askToNotify
}

export const noticeOf = (alert: AlertEvent): { title: string; body: string; text: string } => {
  const level = formatPrice(alert.level, alert.symbol)
  const shown = displaySymbol(alert.symbol)
  const now = formatPrice(alert.price, alert.symbol)
  if (alert.label) {
    return { title: `${shown}: ${alert.label}`, body: `Going ${alert.direction}, now at ${now}`, text: `${shown}: ${alert.label}, going ${alert.direction}` }
  }
  const reading = `${alert.direction === 'up' ? 'Up' : 'Down'} through ${level}, now at ${now}`
  return {
    title: `${shown} crossed ${level}`,
    body: alert.text ? `${reading} · ${alert.text}` : reading,
    text: `${shown} crossed ${level} going ${alert.direction}`,
  }
}

const silent = (): void => undefined

export const useAlerts = ({ notify: given, openAlerts, onFired }: AlertsArgs = {}) => {
  const doji = useDoji()
  const notify = given ?? (doji.desktop ? silent : notifyDesktop)
  const open = openAlerts ?? doji.openAlerts
  const [fired, setFired] = useState<FiredNotice[]>([])
  const latest = useRef({ notify, open, onFired })
  const seen = useRef(new Set<string>())

  useEffect(() => {
    latest.current = { notify, open, onFired }
  })

  useEffect(() => {
    const announce = (title: string, body: string): void => {
      try {
        latest.current.notify(title, body)
      } catch {
        return
      }
    }
    return latest.current.open((alerts) => {
      const fresh = alerts.filter((alert) => !seen.current.has(alert.id))
      fresh.forEach((alert) => seen.current.add(alert.id))
      const notices = fresh.map((alert): FiredNotice => {
        const notice = noticeOf(alert)
        announce(notice.title, notice.body)
        return { id: alert.id, text: notice.text, time: clockOf(new Date(alert.at)) }
      })
      if (notices.length === 0) return
      setFired((previous) => [...previous, ...notices])
      latest.current.onFired?.()
    })
  }, [])

  const dismiss = useCallback((id: string) => setFired((previous) => previous.filter((notice) => notice.id !== id)), [])

  return { fired, dismiss }
}
