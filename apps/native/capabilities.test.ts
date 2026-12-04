import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { googleUrlsFrom } from '../../packages/core/googleClient'

type Capability = { permissions: (string | { identifier: string; allow?: { url: string }[] })[] }

const capability = JSON.parse(readFileSync(new URL('./src-tauri/capabilities/default.json', import.meta.url), 'utf8')) as Capability

const allowed = (): string[] => {
  const http = capability.permissions.find((permission) => typeof permission !== 'string' && permission.identifier === 'http:default')
  return typeof http === 'object' ? (http.allow ?? []).map((entry) => entry.url) : []
}

test("Should let the window reach Google's token, revoke and Drive addresses, and no other address of Google", () => {
  const urls = googleUrlsFrom({})
  const origins = [urls.token, urls.revoke, urls.api].map((url) => `${new URL(url).origin}/*`)
  origins.forEach((origin) => expect(allowed()).toContain(origin))
  expect(allowed().filter((url) => /google/.test(url)).sort()).toEqual([...new Set(origins)].sort())
  expect(allowed().some((url) => url.includes('accounts.google.com'))).toBe(false)
  expect(new URL(urls.auth).origin).toBe('https://accounts.google.com')
})

test('Should not let the window check for or install updates', () => {
  const identifiers = capability.permissions.map((permission) => (typeof permission === 'string' ? permission : permission.identifier))
  expect(identifiers.filter((identifier) => identifier.startsWith('updater:'))).toEqual([])
})
