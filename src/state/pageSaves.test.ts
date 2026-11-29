// The saves of a page against the server's own routes and store, over a network the test controls.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { trackSaves } from '../../packages/core/googleSync'
import { createNodeFiles } from '../../server/node/files'
import { type ApiResult, createApi } from '../../packages/core/routes'
import { createStateStore } from '../../packages/core/stateStore'
import { type AppState, DEFAULT_STATE, type TrendLine } from '../../shared/types'
import { createHttpClient } from '../api/httpClient'
import { createStateSync } from './stateSync'

const line = (id: string): TrendLine => ({
  id,
  pane: 'price',
  timeframe: 'D',
  p1: { date: '2026-11-18', value: 10 },
  p2: { date: '2026-11-23', value: 12 },
  color: '#2962FF',
  width: 2,
  extendRight: false,
  pricedAt: '2026-11-23',
})

const { putState } = createHttpClient()

// Too big to outlive the page whole: a page being left sends only what changed.
const HEAVY: AppState = { ...DEFAULT_STATE, lines: { AAPL: Array.from({ length: 400 }, (_, index) => line(`line-${index}`)) } }

const SIZES = [
  ['sent whole', DEFAULT_STATE, 'PUT'],
  ['sent as changes', HEAVY, 'PATCH'],
] as const

const LONG_NOTES: AppState = { ...DEFAULT_STATE, notes: Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`S${index}`, 'x'.repeat(5000)])) }

const KEEPALIVE_MAX_BYTES = 65_536

const dirs: string[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

const settled = () => new Promise<void>((done) => setTimeout(done, 0))

// A page open over a server. Each save reaches doji, and its answer the page, only when the test says so.
const open = async (initial: AppState) => {
  const dir = await mkdtemp(join(tmpdir(), 'doji-page-'))
  dirs.push(dir)
  const store = createStateStore(createNodeFiles(dir), () => new Date())
  await store.save(initial, 1)
  let held: Promise<void> | undefined
  const state = trackSaves(store, {
    beforeSave: async () => {
      const wait = held
      held = undefined
      await wait
    },
    saved: () => undefined,
  })
  const api = createApi({ state } as unknown as Parameters<typeof createApi>[0])
  const sent: ReturnType<typeof travelling>[] = []
  const travelling = (init: RequestInit, resolve: (response: unknown) => void, reject: (error: Error) => void) => {
    let reply: Promise<ApiResult> | undefined
    const arrive = (): void => {
      reply = api({ method: init.method as string, path: '/api/state', query: new URLSearchParams(), body: JSON.parse(init.body as string) })
    }
    const answer = async (): Promise<void> => {
      const result = (await reply) as { status: number; body: unknown }
      resolve({ ok: result.status === 200, status: result.status, json: async () => result.body })
      await settled()
    }
    const fail = async (): Promise<void> => {
      reject(new TypeError('Failed to fetch'))
      await settled()
    }
    return {
      method: init.method,
      arrive,
      answer,
      deliver: () => {
        arrive()
        return answer()
      },
      drop: fail,
      loseAnswer: async () => {
        arrive()
        await reply
        await fail()
      },
    }
  }
  vi.stubGlobal('fetch', (_path: string, init: RequestInit) => {
    if (init.keepalive && new TextEncoder().encode(init.body as string).length > KEEPALIVE_MAX_BYTES) {
      return Promise.reject(new TypeError('Failed to fetch'))
    }
    return new Promise((resolve, reject) => sent.push(travelling(init, resolve, reject)))
  })
  const events: string[] = []
  let timer: (() => void) | null = null
  const sync = createStateSync({
    put: putState,
    onSaved: () => events.push('saved'),
    onConflict: () => events.push('conflict'),
    onFailed: () => events.push('failed'),
    setTimer: (run) => (timer = run),
    clearTimer: () => {
      timer = null
    },
    delayMs: 300,
    retryMs: 5000,
  })
  let shown = await store.read()
  sync.loaded(shown)
  const edit = (over: Partial<AppState>): void => {
    shown = { ...shown, ...over }
    sync.changed(shown)
  }
  const note = (text: string): void => edit({ notes: { KO: text } })
  const wait = (): void => {
    const run = timer
    timer = null
    run?.()
  }
  const hold = (): (() => void) => {
    let release: () => void = () => undefined
    held = new Promise<void>((done) => (release = done))
    return () => release()
  }
  // A save as the pause after a change ends, and one as the page is left.
  const save = (text: string): void => {
    note(text)
    wait()
  }
  const leave = (text?: string): void => {
    if (text !== undefined) note(text)
    sync.flush()
  }
  return { store, sync, sent, events, edit, note, wait, hold, save, leave, kept: async () => (await store.read()).notes.KO }
}

test.each(SIZES)('Should keep the last change when the newest saves are lost and the page is left again, %s', async (_size, initial, method) => {
  const page = await open(initial)
  page.save('a')
  page.leave('b')
  page.leave('c')
  await page.sent[1].deliver()
  await page.sent[2].drop()
  page.leave()
  expect(page.sent.map((request) => request.method)).toEqual(['PUT', method, method, method])
  await page.sent[3].deliver()
  await page.sent[0].deliver()
  expect(await page.kept()).toBe('c')
  expect(page.events).not.toContain('conflict')
})

test.each(SIZES)('Should write the change sent as the page is left though the save under way never arrives, %s', async (_size, initial) => {
  const page = await open(initial)
  page.save('a')
  page.leave('b')
  await page.sent[0].drop()
  await page.sent[1].deliver()
  expect(await page.kept()).toBe('b')
  expect(page.events).toEqual(['saved'])
})

test.each(SIZES)('Should save the next change after a save whose answer was lost, %s', async (_size, initial) => {
  const page = await open(initial)
  page.save('a')
  page.leave('b')
  await page.sent[0].deliver()
  await page.sent[1].loseAnswer()
  page.save('c')
  await page.sent[2].deliver()
  expect(await page.kept()).toBe('c')
  expect(page.events).toEqual(['failed', 'saved'])
})

test.each(SIZES)('Should keep the newest change when it reaches doji before the save it overtook, %s', async (_size, initial) => {
  const page = await open(initial)
  page.save('a')
  page.leave('b')
  await page.sent[1].deliver()
  await page.sent[0].deliver()
  expect(await page.kept()).toBe('b')
  expect(page.events).toEqual(['saved'])
})

test.each(SIZES)('Should reload rather than write over what someone else saved between two saves, %s', async (_size, initial) => {
  const page = await open(initial)
  page.save('a')
  await page.sent[0].deliver()
  const current = await page.store.read()
  await page.store.save({ ...current, notes: { KO: 'from an AI app' } }, current.rev)
  page.leave('b')
  await page.sent[1].deliver()
  expect(page.events).toEqual(['saved', 'conflict'])
  expect(await page.kept()).toBe('from an AI app')
})

test.each([
  ['first', [1, 0]],
  ['second', [0, 1]],
])('Should keep what both say when the changes sent as the page is left reach doji %s', async (_when, order) => {
  const page = await open(HEAVY)
  page.edit({ holdings: { KO: { quantity: 2, price: 50 } } })
  page.wait()
  page.edit({ theme: 'light' })
  page.sync.flush()
  expect(page.sent.map((request) => request.method)).toEqual(['PUT', 'PATCH'])
  for (const index of order) await page.sent[index].deliver()
  expect(await page.store.read()).toMatchObject({ theme: 'light', holdings: { KO: { quantity: 2, price: 50 } } })
  expect(page.events).toEqual(['saved'])
})

test('Should keep what a save still waiting changed when only the changes of the next one are sent', async () => {
  const page = await open(HEAVY)
  const release = page.hold()
  page.edit({ holdings: { KO: { quantity: 2, price: 50 } } })
  page.wait()
  page.sent[0].arrive()
  page.edit({ theme: 'light' })
  page.sync.flush()
  expect(page.sent[1].method).toBe('PATCH')
  page.sent[1].arrive()
  await settled()
  release()
  await page.sent[0].answer()
  await page.sent[1].answer()
  expect(await page.store.read()).toMatchObject({ theme: 'light', holdings: { KO: { quantity: 2, price: 50 } } })
  expect(page.events).toEqual(['saved'])
})

test('Should keep a note written as the page is left though all the notes together are too big to outlive it', async () => {
  const page = await open(LONG_NOTES)
  page.edit({ notes: { ...LONG_NOTES.notes, KO: 'thesis' } })
  page.sync.flush()
  await page.sent[0]?.deliver()
  expect((await page.store.read()).notes).toEqual({ ...LONG_NOTES.notes, KO: 'thesis' })
})

test('Should keep a theme changed as the page is left while a note is being saved, with long notes', async () => {
  const page = await open(LONG_NOTES)
  page.edit({ notes: { ...LONG_NOTES.notes, KO: 'thesis' } })
  page.wait()
  page.edit({ theme: 'light' })
  page.sync.flush()
  await page.sent[0].drop()
  await page.sent[1]?.deliver()
  expect(await page.store.read()).toMatchObject({ theme: 'light', notes: { ...LONG_NOTES.notes, KO: 'thesis' } })
})

test('Should send the changes as the page is left even when they are too big to outlive it', async () => {
  const page = await open(DEFAULT_STATE)
  page.edit({ lines: { AAPL: HEAVY.lines.AAPL } })
  page.sync.flush()
  await page.sent[0]?.deliver()
  expect((await page.store.read()).lines.AAPL).toHaveLength(400)
})
