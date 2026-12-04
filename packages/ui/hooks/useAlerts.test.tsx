import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import type { AlertEvent } from '../../shared/types'
import { DojiProvider } from '../api/DojiContext'
import type { DesktopApi } from '../api/client'
import { createHttpClient } from '../api/httpClient'
import { noticeOf, useAlerts, useAskToNotify } from './useAlerts'

afterEach(() => vi.unstubAllGlobals())

const alert = (over: Partial<AlertEvent> = {}): AlertEvent => ({
  id: 'a1',
  symbol: 'AAPL',
  level: 190.5,
  price: 190.62,
  direction: 'up',
  at: new Date(2026, 10, 24, 15, 32).toISOString(),
  text: null,
  ...over,
})

const setup = (notify = vi.fn(), onFired = vi.fn()) => {
  const listeners: ((alerts: AlertEvent[]) => void)[] = []
  let closed = 0
  const openAlerts = (onAlerts: (alerts: AlertEvent[]) => void) => {
    listeners.push(onAlerts)
    return () => {
      closed += 1
    }
  }
  const hook = renderHook(() => useAlerts({ notify, openAlerts, onFired }))
  const fire = (alerts: AlertEvent[]) => act(() => listeners.forEach((listener) => listener(alerts)))
  return { notify, onFired, fire, closed: () => closed, ...hook }
}

test('Should stay quiet until the server says an alert fired', () => {
  const { notify, result } = setup()
  expect(result.current.fired).toEqual([])
  expect(notify).not.toHaveBeenCalled()
})

test('Should notify and list an alert the server fired, with the text of its line', () => {
  const { notify, fire, result } = setup()
  fire([alert({ text: 'R1' })])
  expect(notify).toHaveBeenCalledWith('AAPL crossed 190.50', 'Up through 190.50, now at 190.62 · R1')
  expect(result.current.fired).toEqual([{ id: 'a1', text: 'AAPL crossed 190.50 going up', time: '15:32' }])
})

test('Should say when the price crossed going down', () => {
  const { notify, fire, result } = setup()
  fire([alert({ direction: 'down', price: 190.3 })])
  expect(notify).toHaveBeenCalledWith('AAPL crossed 190.50', 'Down through 190.50, now at 190.30')
  expect(result.current.fired[0].text).toBe('AAPL crossed 190.50 going down')
})

test('Should let a fired alert be dismissed from the list and list it once even if told twice', () => {
  const { fire, result } = setup()
  fire([alert()])
  fire([alert()])
  expect(result.current.fired).toHaveLength(1)
  act(() => result.current.dismiss('a1'))
  expect(result.current.fired).toEqual([])
})

test('Should still list the alert when the notification fails', () => {
  const { fire, result } = setup(
    vi.fn(() => {
      throw new Error('denied')
    }),
  )
  fire([alert()])
  expect(result.current.fired).toHaveLength(1)
})

test('Should stop listening when the page closes', () => {
  const { unmount, closed } = setup()
  unmount()
  expect(closed()).toBe(1)
})

test('Should name what an indicator alert watched', () => {
  const { notify, fire, result } = setup()
  fire([alert({ level: 30, price: 58.1, direction: 'down', label: 'RSI 14 crosses 30' })])
  expect(notify).toHaveBeenCalledWith('AAPL: RSI 14 crosses 30', 'Going down, now at 58.10')
  expect(result.current.fired[0].text).toBe('AAPL: RSI 14 crosses 30, going down')
})

test('Should say that alerts fired, so the saved state can be read again, but not for alerts already seen', () => {
  const { onFired, fire } = setup()
  fire([alert()])
  expect(onFired).toHaveBeenCalledTimes(1)
  fire([alert()])
  expect(onFired).toHaveBeenCalledTimes(1)
})

const desktop: DesktopApi = { startAtLogin: { get: async () => false, set: async (on) => on }, menuTexts: async () => undefined }

const inApp = ({ children }: { children: ReactNode }) => <DojiProvider value={{ ...createHttpClient(), desktop }}>{children}</DojiProvider>

const stubNotification = () => {
  const shown: [string, NotificationOptions | undefined][] = []
  const requested = vi.fn(async () => 'granted' as NotificationPermission)
  class Fake {
    static permission: NotificationPermission = 'granted'
    static requestPermission = requested
    constructor(title: string, options?: NotificationOptions) {
      shown.push([title, options])
    }
  }
  vi.stubGlobal('Notification', Fake)
  return { shown, requested, Fake }
}

test('Should show a web notification by default outside the app', () => {
  const { shown } = stubNotification()
  const listeners: ((alerts: AlertEvent[]) => void)[] = []
  renderHook(() => useAlerts({ openAlerts: (listener) => (listeners.push(listener), () => undefined) }))
  act(() => listeners.forEach((listener) => listener([alert()])))
  expect(shown).toEqual([['AAPL crossed 190.50', { body: 'Up through 190.50, now at 190.62' }]])
})

test('Should show no web notification in the app, which notifies from its own side, and still list the alert', () => {
  const { shown } = stubNotification()
  const listeners: ((alerts: AlertEvent[]) => void)[] = []
  const { result } = renderHook(() => useAlerts({ openAlerts: (listener) => (listeners.push(listener), () => undefined) }), { wrapper: inApp })
  act(() => listeners.forEach((listener) => listener([alert()])))
  expect(shown).toEqual([])
  expect(result.current.fired).toHaveLength(1)
})

test('Should ask for the permission to notify outside the app and not inside it', () => {
  const { requested, Fake } = stubNotification()
  Fake.permission = 'default'
  renderHook(() => useAskToNotify()()).unmount()
  expect(requested).toHaveBeenCalledTimes(1)
  renderHook(() => useAskToNotify()(), { wrapper: inApp }).unmount()
  expect(requested).toHaveBeenCalledTimes(1)
})

test('Should write the title, the body and the line of the list of an alert', () => {
  expect(noticeOf(alert({ text: 'R1' }))).toEqual({
    title: 'AAPL crossed 190.50',
    body: 'Up through 190.50, now at 190.62 · R1',
    text: 'AAPL crossed 190.50 going up',
  })
  expect(noticeOf(alert({ symbol: 'BTC-USD', level: 10000000, price: 10000010, label: 'RSI 14 crosses 30', direction: 'down' }))).toEqual({
    title: 'BTC-USD: RSI 14 crosses 30',
    body: 'Going down, now at 10,000,010.00',
    text: 'BTC-USD: RSI 14 crosses 30, going down',
  })
})
