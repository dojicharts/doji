import { expect, test } from 'vitest'
import { offlineFrom, serverPort, testHooksOn } from './serverEnv'

test('Should turn the test hooks on only with DOJI_TEST_HOOKS set to 1', () => {
  expect(testHooksOn({ DOJI_TEST_HOOKS: '1' })).toBe(true)
  expect(testHooksOn({ DOJI_TEST_HOOKS: '0' })).toBe(false)
  expect(testHooksOn({ DOJI_TEST_HOOKS: 'true' })).toBe(false)
  expect(testHooksOn({})).toBe(false)
})

test('Should use the port in PORT and 4780 when it is missing or empty', () => {
  expect(serverPort({})).toBe(4780)
  expect(serverPort({ PORT: '4790' })).toBe(4790)
  expect(serverPort({ PORT: '' })).toBe(4780)
})

test('Should ask everyone unless DOJI_OFFLINE is set to something', () => {
  const online = { yahoo: false, telegram: false, google: false }
  expect(offlineFrom({})).toEqual(online)
  expect(offlineFrom({ DOJI_OFFLINE: '' })).toEqual(online)
})

test('Should cut off Yahoo, Telegram and Google when offline, but those given an address for a test', () => {
  expect(offlineFrom({ DOJI_OFFLINE: '1' })).toEqual({ yahoo: true, telegram: true, google: true })
  const faked = { DOJI_OFFLINE: '1', DOJI_TELEGRAM_API: 'http://127.0.0.1:4799', DOJI_GOOGLE_API: 'http://127.0.0.1:4798' }
  expect(offlineFrom(faked)).toEqual({ yahoo: true, telegram: false, google: false })
  expect(offlineFrom({ DOJI_OFFLINE: '1', DOJI_TELEGRAM_API: '', DOJI_GOOGLE_API: '' })).toEqual({
    yahoo: true,
    telegram: true,
    google: true,
  })
})
