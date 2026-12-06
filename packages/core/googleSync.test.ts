import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { normalizeState } from '../shared/normalizeState'
import { STATE_FORMAT, completeFields, docOf, driveFileText, unknownOf } from '../shared/stateDoc'
import { type AppState, DEFAULT_STATE, type HorizontalLine, type StateProblem } from '../shared/types'
import { createAlertMonitor } from './alertMonitor'
import { type GoogleAuth, type GoogleErrorKind, googleError, isGoogleError } from './googleAuth'
import type { Drive, DriveFile } from './googleDrive'
import { missingSecret } from './secrets'
import { createNodeFiles } from '../../apps/server/node/files'
import { type LocalStateFile, type SaveOutcome, createStateStore, unreadableState } from './stateStore'
import { createGoogleSync, decideSync, driveTextOf, hashOf, summaryOf, trackSaves } from './googleSync'

const NOW = Date.parse('2026-11-27T12:00:00.000Z')
const MINUTE = 60_000
const CLIENT = { id: 'client-id', secret: 'client-secret' }

const stateWith = (symbol: string, over: Partial<AppState> = {}): AppState => ({ ...DEFAULT_STATE, symbol, ...over })

const idle = () => new Promise<void>((done) => setTimeout(done, 0))

// A copy of Drive without what doji writes about itself, so that it reads as the settings it holds.
const bare = (text: string): string => {
  try {
    const { doji, ...rest } = JSON.parse(text) as Record<string, unknown>
    return doji === undefined ? text : JSON.stringify(rest, null, 2)
  } catch {
    return text
  }
}

// `versions` are the texts a file has had, oldest first, as its history in Drive keeps them.
type StoredFile = { id: string; folderId: string; text: string; changedAt: number; trashed: boolean; versions: string[] }

const fakeGoogle = () => {
  // `noHistory`: the versions of a file cannot be told. `historyFrom`: how many of the oldest ones Drive no longer lists.
  const box = { down: null as GoogleErrorKind | null, expired: false, email: 'ana@example.com', checksum: '', noHistory: false, historyFrom: 0, revokeDown: null as GoogleErrorKind | null }
  const folders: string[] = []
  const files: StoredFile[] = []
  const uploads: string[] = []
  const revoked: string[] = []
  const refreshes: string[] = []
  // As in Drive, an id is not given again after its file is gone.
  let ids = 0
  const newFileId = (): string => `file-${(ids += 1)}`
  const checksumOf = (text: string): string => createHash('md5').update(box.checksum + text).digest('hex')
  const infoOf = (file: StoredFile): DriveFile => ({ id: file.id, hash: checksumOf(file.text), changedAt: file.changedAt })
  const keep = (file: StoredFile, text: string, changedAt: number): void => {
    Object.assign(file, { text, changedAt })
    file.versions.push(text)
  }
  const found = (id: string) => files.find((file) => file.id === id && !file.trashed)
  const put = (text: string, changedAt: number): void => {
    if (folders.length === 0) folders.push('folder-1')
    const file = files.find((candidate) => !candidate.trashed)
    if (file) keep(file, text, changedAt)
    else files.push({ id: newFileId(), folderId: folders[0], text, changedAt, trashed: false, versions: [text] })
  }
  const raw = (): string | undefined => files.find((file) => !file.trashed)?.text
  const stored = (): string | undefined => {
    const text = raw()
    return text === undefined ? undefined : bare(text)
  }
  const drive = (token: (fresh?: boolean) => Promise<string>, gate: () => Promise<void>): Drive => {
    const reach = async (): Promise<void> => {
      await token()
      await gate()
      if (box.down) throw googleError(box.down)
    }
    const write = async (file: StoredFile, text: string, changedAt: number): Promise<DriveFile> => {
      keep(file, text, changedAt)
      uploads.push(bare(text))
      return infoOf(file)
    }
    return {
      email: async () => {
        await reach()
        return box.email
      },
      findFolder: async () => {
        await reach()
        return folders[0] ?? null
      },
      createFolder: async () => {
        await reach()
        folders.push(`folder-${folders.length + 1}`)
        return folders.at(-1) as string
      },
      findFile: async (folderId) => {
        await reach()
        const file = files.find((candidate) => candidate.folderId === folderId && !candidate.trashed)
        return file ? infoOf(file) : null
      },
      fileInfo: async (id) => {
        await reach()
        const file = found(id)
        return file ? infoOf(file) : null
      },
      download: async (id) => {
        await reach()
        return found(id)?.text ?? ''
      },
      create: async (folderId, text, changedAt) => {
        await reach()
        const file = { id: newFileId(), folderId, text: '', changedAt, trashed: false, versions: [] }
        files.push(file)
        return write(file, text, changedAt)
      },
      update: async (id, text, changedAt) => {
        await reach()
        return write(found(id) as StoredFile, text, changedAt)
      },
      revisions: async (id) => {
        await reach()
        const file = found(id)
        return box.noHistory || !file ? null : file.versions.slice(box.historyFrom).map(checksumOf)
      },
    }
  }
  return { box, folders, files, uploads, revoked, refreshes, drive, put, stored, raw }
}

type Google = ReturnType<typeof fakeGoogle>

const fakeAuth = (google: Google, clock: { at: number }) => {
  let pending: string | null = null
  let exchange: () => Promise<void> = async () => undefined
  let refreshing: () => Promise<void> = async () => undefined
  const auth: GoogleAuth = {
    start: async () => (pending = 'https://accounts.example/sign-in?state=s1'),
    pendingUrl: () => pending,
    cancel: () => {
      pending = null
    },
    finish: async (query) => {
      if (!pending) throw googleError('invalid_state')
      pending = null
      await exchange()
      if (query.get('error')) throw googleError('denied')
      return { accessToken: 'access-secret', expiresAt: clock.at + 60 * MINUTE, refreshToken: 'refresh-secret' }
    },
    refresh: async (token) => {
      google.refreshes.push(token)
      await refreshing()
      if (google.box.expired) throw googleError('expired')
      return { accessToken: 'access-secret-2', expiresAt: clock.at + 60 * MINUTE }
    },
    // As Google: taking a token away takes the access of the whole account, so no other computer gets a new access token.
    revoke: async (token) => {
      if (google.box.revokeDown) throw googleError(google.box.revokeDown)
      google.revoked.push(token)
      google.box.expired = true
    },
  }
  return {
    auth,
    holdExchange: (wait: () => Promise<void>) => {
      exchange = wait
    },
    holdRefresh: (wait: () => Promise<void>) => {
      refreshing = wait
    },
  }
}

const computer = (google: Google, initial: AppState | null = null, saved: unknown = null, version = '0.1.0') => {
  const clock = { at: NOW }
  const local = { state: initial, changedAt: initial ? NOW - MINUTE : (null as number | null), refusals: 0, keepFails: false, keeping: undefined as Promise<void> | undefined, reportedTime: undefined as number | undefined, replacing: undefined as Promise<void> | undefined, lineage: initial ? '' : (null as string | null), lineages: 0, problem: null as StateProblem | null }
  const kept: string[] = []
  const copies: AppState[] = []
  const replaced: AppState[] = []
  const account = { saved, refuses: false, failReads: 0, beforeToken: () => undefined as void, saving: undefined as Promise<void> | undefined, clearing: undefined as Promise<void> | undefined }
  const base = { saved: null as unknown, refuses: false }
  const timers: { run: () => void; ms: number }[] = []
  const gate = { wait: async () => undefined as void }
  const tokens: string[] = []
  const { auth, holdExchange, holdRefresh } = fakeAuth(google, clock)
  const read = async () => local.state ?? normalizeState(null)
  // As the real store: a write over settings keeps their lineage, and one over none starts another.
  // It also keeps the fields it does not know.
  const write = (state: object, changedAt: number): void => {
    if (local.changedAt === null) local.lineage = `lineage-${(local.lineages += 1)}`
    local.state = { ...unknownOf(local.state ?? {}), ...state } as AppState
    local.changedAt = changedAt
  }
  const sync = createGoogleSync({
    client: CLIENT,
    auth,
    makeDrive: (token) =>
      google.drive(
        async (fresh) => {
          account.beforeToken()
          const value = await token(fresh)
          tokens.push(value)
          return value
        },
        () => gate.wait(),
      ),
    local: {
      read: async () => {
        if (local.problem) throw unreadableState(local.problem, null)
        return read()
      },
      changedAt: async () => local.reportedTime ?? local.changedAt,
      snapshot: async () => {
        if (local.problem) throw unreadableState(local.problem, null)
        return {
          state: await read(),
          doc: docOf(local.state),
          changedAt: local.changedAt,
          lineage: local.changedAt === null ? null : local.lineage,
          lost: false,
        }
      },
      keepCopy: async (text) => {
        if (local.keepFails) throw new Error('disk full')
        await local.keeping
        kept.push(text)
      },
      replace: async (doc, baseRev) => {
        await local.replacing
        const current = await read()
        if (local.refusals > 0 || baseRev !== current.rev) {
          local.refusals -= 1
          return { ok: false, reason: 'conflict' }
        }
        if (local.state) copies.push(local.state)
        write({ ...completeFields(doc), rev: current.rev + 1 }, clock.at)
        return { ok: true, rev: current.rev + 1, lineage: local.lineage as string }
      },
    },
    store: {
      load: async () => {
        if (account.failReads > 0) {
          account.failReads -= 1
          throw new Error('cannot read')
        }
        if (account.saved === null) throw missingSecret('google')
        return account.saved
      },
      save: async (data) => {
        await account.saving
        if (account.refuses) throw new Error('disk full')
        account.saved = JSON.parse(JSON.stringify(data))
      },
      clear: async () => {
        await account.clearing
        account.saved = null
      },
    },
    base: {
      load: async () => {
        if (base.saved === null) throw new Error('no file')
        return base.saved
      },
      save: async (data) => {
        if (base.refuses) throw new Error('disk full')
        base.saved = JSON.parse(JSON.stringify(data))
      },
      clear: async () => {
        base.saved = null
      },
    },
    version,
    onReplaced: (state) => replaced.push(state),
    now: () => clock.at,
    setTimer: (run, ms) => {
      const timer = { run, ms }
      timers.push(timer)
      return timer
    },
    clearTimer: (timer) => {
      const index = timers.indexOf(timer as (typeof timers)[number])
      if (index >= 0) timers.splice(index, 1)
    },
  })
  const save = async (state: AppState, baseRev: number): Promise<SaveOutcome> => {
    const current = await read()
    if (baseRev !== current.rev) return { ok: false, reason: 'conflict' }
    write({ ...normalizeState(state), rev: current.rev + 1 }, clock.at)
    return { ok: true, rev: current.rev + 1 }
  }
  // The saves of the app, the program for AI apps and the alert monitor, as the server wires them.
  const saves = trackSaves({ read, save }, { beforeSave: () => sync.beforeSave(), saved: () => sync.localChanged() })
  const change = async (over: Partial<AppState>) => {
    const current = await saves.read()
    return saves.save({ ...current, ...over }, current.rev)
  }
  const delays = () => timers.map((timer) => timer.ms).sort((a, b) => a - b)
  const fire = async (ms: number) => {
    const index = timers.findIndex((timer) => timer.ms === ms)
    expect(index, `a timer of ${ms} ms among ${delays().join(', ')}`).toBeGreaterThanOrEqual(0)
    timers.splice(index, 1)[0].run()
    await idle()
  }
  const signIn = async () => {
    await sync.signIn()
    await sync.finishSignIn(new URLSearchParams({ code: 'c1', state: 's1' }))
    await idle()
  }
  // A change of the symbol on screen, or of any other settings.
  const edit = (change: string | Partial<AppState>, at = clock.at) => {
    const current = local.state ?? normalizeState(null)
    const over = typeof change === 'string' ? { symbol: change } : change
    write({ ...current, ...over, rev: current.rev + 1 }, at)
    sync.localChanged()
  }
  return { sync, clock, local, copies, kept, replaced, account, base, gate, tokens, saves, change, delays, fire, signIn, edit, holdExchange, holdRefresh }
}

const SECRETS = /refresh-secret|access-secret/

// What the copy in Drive says about the upload it is.
type Stamp = { by: string; seen: string[]; builtOn: string[]; untold: string[]; overEarlier?: string; cut?: number }

const stampIn = (google: Google) => (JSON.parse(google.raw() as string) as { doji: Stamp }).doji

// The run and number of the upload the copy in Drive is, without where it comes among all uploads.
const uploadIn = (google: Google): string => stampIn(google).seen[0].split(' ').slice(0, 2).join(' ')

const file = (hash: string) => ({ hash })

const known = (remote: string, local = remote) => ({ remote, local })

const here = (hash: string) => ({ exists: true, hash })

const GONE = { exists: false, hash: 'a' }

// Answers the question as the person does who has just seen it.
const choose = async (pc: ReturnType<typeof computer>, keep: 'local' | 'drive') =>
  pc.sync.choose(keep, (await pc.sync.status()).choice?.id ?? '')

test('Should upload when Drive has no file', () => {
  expect(decideSync({ local: here('a'), remote: null, synced: known('a') })).toBe('upload')
})

test('Should upload nothing from a computer without settings', () => {
  expect(decideSync({ local: GONE, remote: null, synced: null })).toBe('none')
  expect(decideSync({ local: GONE, remote: null, synced: known('a') })).toBe('none')
})

test('Should do nothing when both sides have the same content', () => {
  expect(decideSync({ local: here('a'), remote: file('a'), synced: null })).toBe('none')
  expect(decideSync({ local: here('a'), remote: file('a'), synced: known('b') })).toBe('none')
})

test('Should ask the first time when this computer and Drive differ', () => {
  expect(decideSync({ local: here('a'), remote: file('b'), synced: null })).toBe('choose')
})

test('Should take the copy of Drive on a computer without settings', () => {
  expect(decideSync({ local: GONE, remote: file('b'), synced: null })).toBe('download')
})

test('Should take the copy of Drive rather than upload defaults when the settings file went missing', () => {
  expect(decideSync({ local: GONE, remote: file('b'), synced: known('b') })).toBe('download')
})

test('Should download when only Drive changed', () => {
  expect(decideSync({ local: here('a'), remote: file('b'), synced: known('a') })).toBe('download')
})

test('Should upload when only this computer changed', () => {
  expect(decideSync({ local: here('b'), remote: file('a'), synced: known('a') })).toBe('upload')
})

test('Should merge when both sides changed', () => {
  expect(decideSync({ local: here('b'), remote: file('c'), synced: known('a') })).toBe('merge')
})

test('Should leave alone a computer that keeps the copy of Drive written its own way', () => {
  expect(decideSync({ local: here('mine'), remote: file('theirs'), synced: known('theirs', 'mine') })).toBe('none')
})

test('Should download over a computer that did not change what it wrote, however it wrote it', () => {
  expect(decideSync({ local: here('mine'), remote: file('newer'), synced: known('theirs', 'mine') })).toBe('download')
  expect(decideSync({ local: here('theirs'), remote: file('newer'), synced: known('theirs', 'mine') })).toBe('download')
})

test('Should upload a change made over a copy of Drive written its own way', () => {
  expect(decideSync({ local: here('changed'), remote: file('theirs'), synced: known('theirs', 'mine') })).toBe('upload')
})

test('Should leave out of Drive what only matters on this computer', () => {
  const onDisk = { ...stateWith('KO'), rev: 12, savedOn: '2026-11-27', token: 'secret' } as unknown as AppState
  const sent = JSON.parse(driveTextOf(onDisk)) as Record<string, unknown>
  expect(sent).not.toHaveProperty('rev')
  expect(sent).not.toHaveProperty('savedOn')
  expect(sent).not.toHaveProperty('token')
  expect(sent).toMatchObject({ version: 1, symbol: 'KO', watchlists: DEFAULT_STATE.watchlists })
  expect(driveTextOf(stateWith('KO', { rev: 3 }))).toBe(driveTextOf(stateWith('KO', { rev: 90 })))
})

test('Should write the same text again after a round trip through Drive', () => {
  const rich = normalizeState({
    watchlists: [{ id: 'a', name: 'Banks', icon: '🏦', items: [{ symbol: 'SAN.MC', name: 'Santander', exchange: 'MCE' }, { kind: 'section', id: 's', title: 'US' }] }],
    lines: { KO: [{ kind: 'hline', id: 'h', pane: 'price', value: 60, alert: true, text: 'R1' }, { id: 't', pane: 'price', p1: { date: '2026-11-02', value: 1 }, p2: { date: '2026-11-20', value: 2 } }] },
    notes: { KO: 'tesis' },
    holdings: { KO: { quantity: 2, price: 50 } },
    flags: { KO: 'red' },
    filters: [{ id: 'f', name: 'Cheap', scope: 'all', conditions: [{ field: 'rsi', op: 'below', value: 30 }] }],
    indicatorAlerts: { KO: [{ id: 'i', kind: 'rsi', value: 30, armed: true }] },
    lineLooks: { hline: { color: '#FFFFFF', width: 2, lineStyle: 'dashed' } },
    alertHistory: [{ id: 'e', symbol: 'KO', level: 60, price: 61, direction: 'up', at: '2026-11-27T10:00:00.000Z', text: null }],
  })
  const sent = driveTextOf(rich)
  expect(driveTextOf(normalizeState(JSON.parse(sent)))).toBe(sent)
})

test('Should hash a text the way Drive does', () => {
  expect(hashOf('doji')).toBe(createHash('md5').update('doji').digest('hex'))
  expect(hashOf('')).toBe('d41d8cd98f00b204e9800998ecf8427e')
})

test('Should sum up what a copy holds', () => {
  const state = stateWith('KO', {
    watchlists: [
      { id: 'a', name: 'A', items: [{ symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' }, { kind: 'section', id: 's', title: 'Tech' }] },
      { id: 'b', name: 'B', items: [{ symbol: 'KO', name: 'Coca-Cola', exchange: 'NYSE' }, { symbol: 'MSFT', name: 'Microsoft', exchange: 'NASDAQ' }] },
    ],
    lines: normalizeState({ lines: { KO: [{ kind: 'hline', id: '1', pane: 'price', value: 1 }, { kind: 'hline', id: '2', pane: 'price', value: 2 }], MSFT: [{ kind: 'hline', id: '3', pane: 'price', value: 3 }] } }).lines,
  })
  expect(summaryOf(state, NOW)).toEqual({ lists: 2, symbols: 2, drawings: 3, changedAt: '2026-11-27T12:00:00.000Z' })
  expect(summaryOf(state, null).changedAt).toBeNull()
})

test('Should look before each save and tell about the ones that were accepted', async () => {
  const steps: string[] = []
  const store = trackSaves(
    {
      read: async () => stateWith('KO'),
      save: async (_state, baseRev) => {
        steps.push('save')
        return baseRev === 1 ? { ok: true, rev: 2 } : { ok: false, reason: 'conflict' }
      },
    },
    {
      beforeSave: async () => {
        await idle()
        steps.push('look')
      },
      saved: () => steps.push('saved'),
    },
  )
  expect(await store.save(DEFAULT_STATE, 5)).toEqual({ ok: false, reason: 'conflict' })
  expect(steps.splice(0)).toEqual(['look', 'save'])
  expect(await store.save(DEFAULT_STATE, 1)).toEqual({ ok: true, rev: 2 })
  expect(steps.splice(0)).toEqual(['look', 'save', 'saved'])
  expect((await store.read()).symbol).toBe('KO')
  expect(steps).toEqual([])
})

test('Should do nothing without a Google client', async () => {
  const google = fakeGoogle()
  const timers: unknown[] = []
  const sync = createGoogleSync({
    client: null,
    auth: fakeAuth(google, { at: NOW }).auth,
    makeDrive: (token) => google.drive(token, async () => undefined),
    local: {
      read: async () => DEFAULT_STATE,
      replace: async () => ({ ok: true, rev: 2 }),
      keepCopy: async () => undefined,
      changedAt: async () => NOW,
      snapshot: async () => ({ state: DEFAULT_STATE, doc: docOf(DEFAULT_STATE), changedAt: NOW, lineage: '', lost: false }),
    },
    store: { load: async () => ({ email: 'ana@example.com', refreshToken: 'r' }), save: async () => undefined, clear: async () => undefined },
    base: { load: async () => null, save: async () => undefined, clear: async () => undefined },
    version: '0.1.0',
    onReplaced: () => undefined,
    now: () => NOW,
    setTimer: (run) => timers.push(run),
    clearTimer: () => undefined,
  })
  await sync.start()
  sync.localChanged()
  sync.freshen()
  await sync.beforeSave()
  expect(await sync.status()).toEqual({
    configured: false,
    email: null,
    sync: 'signedOut',
    signInUrl: null,
    lastSyncAt: null,
    choice: null,
    replacedRev: null,
    replaced: null,
    replacedAt: null,
    otherDoji: null,
  })
  await expect(sync.signIn()).rejects.toSatisfy((error: unknown) => isGoogleError(error) && error.kind === 'not_configured')
  expect(timers).toEqual([])
  expect(google.folders).toEqual([])
})

test('Should wait for the person while they sign in on the Google page', async () => {
  const pc = computer(fakeGoogle())
  expect(await pc.sync.status()).toMatchObject({ configured: true, sync: 'signedOut', email: null, signInUrl: null })
  expect(await pc.sync.signIn()).toEqual({ url: 'https://accounts.example/sign-in?state=s1' })
  expect(await pc.sync.status()).toMatchObject({ sync: 'waiting', signInUrl: 'https://accounts.example/sign-in?state=s1' })
})

test('Should keep saying it is waiting, then syncing, until the sign-in is over', async () => {
  const pc = computer(fakeGoogle())
  let release: () => void = () => undefined
  pc.holdExchange(() => new Promise<void>((done) => (release = done)))
  await pc.sync.signIn()
  const finishing = pc.sync.finishSignIn(new URLSearchParams({ code: 'c1', state: 's1' }))
  await idle()
  expect(await pc.sync.status()).toMatchObject({ sync: 'waiting', signInUrl: null })
  let open: () => void = () => undefined
  const shut = new Promise<void>((done) => (open = done))
  let calls = 0
  pc.gate.wait = () => ((calls += 1) > 1 ? shut : Promise.resolve())
  release()
  await finishing
  expect(await pc.sync.status()).toMatchObject({ sync: 'syncing', email: 'ana@example.com' })
  open()
  await idle()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
})

test('Should create doji/state.json from this computer the first time, with no secrets in it', async () => {
  const google = fakeGoogle()
  const pc = computer(google, stateWith('KO', { rev: 7 }))
  await pc.signIn()
  expect(google.folders).toEqual(['folder-1'])
  expect(google.uploads).toEqual([driveTextOf(stateWith('KO'))])
  expect(google.files[0]).toMatchObject({ folderId: 'folder-1', changedAt: NOW - MINUTE })
  expect(pc.account.saved).toEqual({
    email: 'ana@example.com',
    refreshToken: 'refresh-secret',
    folderId: 'folder-1',
    fileId: 'file-1',
    syncedHash: hashOf(google.raw() as string),
    localHash: hashOf(driveTextOf(stateWith('KO'))),
    lineage: '',
    lastSyncAt: '2026-11-27T12:00:00.000Z',
    syncedAs: `${stampIn(google).by} 1`,
  })
  const status = await pc.sync.status()
  expect(status).toEqual({
    configured: true,
    email: 'ana@example.com',
    sync: 'idle',
    signInUrl: null,
    lastSyncAt: '2026-11-27T12:00:00.000Z',
    choice: null,
    replacedRev: null,
    replaced: null,
    replacedAt: null,
    otherDoji: null,
  })
  expect(JSON.stringify(status)).not.toMatch(SECRETS)
  expect(google.uploads.join()).not.toMatch(SECRETS)
})

test('Should bring the settings of Drive to a computer that has none, without asking', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('NVDA')), NOW - MINUTE)
  const pc = computer(google)
  await pc.signIn()
  expect(pc.local.state).toMatchObject({ symbol: 'NVDA', rev: 2 })
  expect(pc.replaced).toEqual([pc.local.state])
  expect(google.uploads).toEqual([])
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', replacedRev: 2, choice: null })
})

const differing = async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('NVDA')), NOW - 2 * MINUTE)
  const pc = computer(google, stateWith('KO', { rev: 4 }))
  await pc.signIn()
  return { google, pc }
}

test('Should ask which copy to keep when this computer and Drive differ', async () => {
  const { google, pc } = await differing()
  expect(await pc.sync.status()).toMatchObject({
    sync: 'choose',
    lastSyncAt: null,
    choice: {
      local: { lists: 1, symbols: 8, drawings: 0, changedAt: '2026-11-27T11:59:00.000Z' },
      drive: { lists: 1, symbols: 8, drawings: 0, changedAt: '2026-11-27T11:58:00.000Z' },
    },
  })
  pc.edit('MSFT')
  await pc.fire(3_000)
  await pc.fire(5 * MINUTE)
  expect(google.uploads).toEqual([])
  expect(pc.local.state?.symbol).toBe('MSFT')
  expect(pc.replaced).toEqual([])
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose', choice: { local: { changedAt: '2026-11-27T12:00:00.000Z' } } })
})

test('Should use the copy of Drive when chosen, keeping the one of this computer', async () => {
  const { google, pc } = await differing()
  const status = await choose(pc, 'drive')
  expect(status).toMatchObject({ sync: 'idle', replacedRev: 5, choice: null, lastSyncAt: '2026-11-27T12:00:00.000Z' })
  expect(pc.local.state).toMatchObject({ symbol: 'NVDA', rev: 5 })
  expect(pc.copies.map((state) => state.symbol)).toEqual(['KO'])
  expect(pc.replaced).toEqual([pc.local.state])
  expect(google.uploads).toEqual([])
  const taken = hashOf(driveTextOf(stateWith('NVDA')))
  expect(pc.account.saved).toMatchObject({ syncedHash: taken, localHash: taken })
})

test('Should upload the copy of this computer when chosen', async () => {
  const { google, pc } = await differing()
  const status = await choose(pc, 'local')
  expect(status).toMatchObject({ sync: 'idle', replacedRev: null, choice: null })
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
  expect(pc.local.state?.symbol).toBe('KO')
  expect(pc.copies).toEqual([])
})

test('Should ask again when Drive changed after the question was asked', async () => {
  const { google, pc } = await differing()
  google.put(driveTextOf(stateWith('TSLA')), NOW)
  const status = await choose(pc, 'local')
  expect(status.sync).toBe('choose')
  expect(google.stored()).toBe(driveTextOf(stateWith('TSLA')))
  expect(await choose(pc, 'drive')).toMatchObject({ sync: 'idle' })
  expect(pc.local.state?.symbol).toBe('TSLA')
})

test('Should remember the choice of this computer while offline and upload it later', async () => {
  const { google, pc } = await differing()
  google.box.down = 'offline'
  expect(await choose(pc, 'local')).toMatchObject({ sync: 'offline', choice: null })
  google.box.down = null
  await pc.fire(30_000)
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
})

test('Should use the copy of Drive it already has even while offline', async () => {
  const { google, pc } = await differing()
  google.box.down = 'offline'
  await pc.fire(5 * MINUTE)
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  await choose(pc, 'drive')
  expect(pc.local.state?.symbol).toBe('NVDA')
})

test('Should ignore an answer when there is no question', async () => {
  const google = fakeGoogle()
  const pc = computer(google, stateWith('KO'))
  await pc.signIn()
  expect(await choose(pc, 'drive')).toMatchObject({ sync: 'idle' })
  expect(pc.copies).toEqual([])
  expect(google.uploads).toHaveLength(1)
})

test('Should not ask anything when both copies are already the same', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO')), NOW - MINUTE)
  const pc = computer(google, stateWith('KO', { rev: 9 }))
  await pc.signIn()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null, lastSyncAt: '2026-11-27T12:00:00.000Z' })
  expect(google.uploads).toEqual([])
  expect(pc.copies).toEqual([])
})

const synced = async (google = fakeGoogle()) => {
  const pc = computer(google, stateWith('KO'))
  await pc.signIn()
  google.uploads.splice(0)
  return { google, pc }
}

test('Should tell whether a look asked for now compared this computer with Drive', async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  expect(await pc.sync.lookNow()).toBe(true)
  expect(pc.local.state).toMatchObject({ symbol: 'NVDA' })
  google.box.down = 'offline'
  expect(await pc.sync.lookNow()).toBe(false)
  google.box.down = null

  // A look already under way ends well, and says nothing about the one asked for after it.
  let open: () => void = () => undefined
  const shut = new Promise<void>((done) => (open = done))
  let calls = 0
  pc.gate.wait = () => {
    if ((calls += 1) === 1) return shut
    google.box.down = 'offline'
    return Promise.resolve()
  }
  const underWay = pc.sync.syncNow()
  await idle()
  const asked = pc.sync.lookNow()
  open()
  await underWay
  expect(await asked).toBe(false)
  expect(calls).toBe(2)

  const waiting = await differing()
  expect(await waiting.pc.sync.lookNow()).toBe(false)
  expect(await computer(fakeGoogle(), stateWith('KO')).sync.lookNow()).toBe(false)
})

test('Should upload once, three seconds after the last of several changes', async () => {
  const { google, pc } = await synced()
  pc.edit('MSFT')
  pc.edit('NVDA')
  pc.edit('TSLA')
  await idle()
  expect(google.uploads).toEqual([])
  expect(pc.delays()).toEqual([3_000, 5 * MINUTE])
  await pc.fire(3_000)
  expect(google.uploads).toEqual([driveTextOf(stateWith('TSLA'))])
  expect(pc.delays()).toEqual([5 * MINUTE])
  expect(google.folders).toHaveLength(1)
  expect(google.files).toHaveLength(1)
})

test('Should upload a change made while an upload was under way', async () => {
  const { google, pc } = await synced()
  let open: () => void = () => undefined
  const shut = new Promise<void>((done) => (open = done))
  let calls = 0
  pc.gate.wait = () => ((calls += 1) === 2 ? shut : Promise.resolve())
  pc.edit('MSFT')
  await pc.fire(3_000)
  pc.edit('NVDA')
  await pc.fire(3_000)
  open()
  await idle()
  expect(google.stored()).toBe(driveTextOf(stateWith('NVDA')))
  expect(google.uploads.at(-1)).toBe(driveTextOf(stateWith('NVDA')))
})

test('Should download what another computer uploaded and say the settings were replaced', async () => {
  const { google, pc } = await synced()
  const other = computer(google)
  await other.signIn()
  other.clock.at = NOW + MINUTE
  other.edit('NVDA')
  await other.fire(3_000)
  pc.clock.at = NOW + 2 * MINUTE
  const status = await pc.sync.syncNow()
  expect(pc.local.state).toMatchObject({ symbol: 'NVDA' })
  expect(pc.copies.map((state) => state.symbol)).toEqual(['KO'])
  expect(pc.replaced).toEqual([pc.local.state])
  expect(status).toMatchObject({ sync: 'idle', replacedRev: pc.local.state?.rev, lastSyncAt: '2026-11-27T12:02:00.000Z' })
})

test('Should look at Drive every five minutes', async () => {
  const { google, pc } = await synced()
  await pc.sync.start()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  await pc.fire(5 * MINUTE)
  expect(pc.local.state?.symbol).toBe('NVDA')
  expect(pc.delays()).toEqual([5 * MINUTE])
  google.put(driveTextOf(stateWith('TSLA')), NOW + 6 * MINUTE)
  await pc.fire(5 * MINUTE)
  expect(pc.local.state?.symbol).toBe('TSLA')
})

test('Should read Drive again before uploading, so a newer change of another computer wins', async () => {
  const { google, pc } = await synced()
  pc.edit('MSFT', NOW + MINUTE)
  google.put(driveTextOf(stateWith('NVDA')), NOW + 2 * MINUTE)
  await pc.fire(3_000)
  expect(google.uploads).toEqual([])
  expect(pc.local.state?.symbol).toBe('NVDA')
  expect(pc.copies.map((state) => state.symbol)).toEqual(['MSFT'])
})

test('Should upload over an older change of another computer', async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  pc.edit('MSFT', NOW + 2 * MINUTE)
  await pc.fire(3_000)
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
  expect(pc.replaced).toEqual([])
  expect(google.files[0].changedAt).toBe(NOW + 2 * MINUTE)
})

test.each([
  ['text that is not JSON', 'not json'],
  ['no version', JSON.stringify({ watchlists: [] })],
  ['another version', JSON.stringify({ version: 2, watchlists: [] })],
  ['no watchlists', JSON.stringify({ version: 1 })],
  ['an empty list of watchlists', JSON.stringify({ version: 1, watchlists: [] })],
  ['an empty file', ''],
])('Should never replace the settings with a Drive file holding %s', async (_name, text) => {
  const { google, pc } = await synced()
  google.put(text, NOW + MINUTE)
  await pc.sync.syncNow()
  expect(pc.local.state?.symbol).toBe('KO')
  expect(pc.replaced).toEqual([])
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
})

test('Should not offer a broken Drive file the first time', async () => {
  const google = fakeGoogle()
  google.put('not json', NOW)
  const pc = computer(google, stateWith('KO'))
  await pc.signIn()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
})

test('Should create the file again when it was put in the bin', async () => {
  const { google, pc } = await synced()
  google.files[0].trashed = true
  await pc.sync.syncNow()
  expect(google.files).toHaveLength(2)
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
  expect(pc.account.saved).toMatchObject({ fileId: 'file-2' })
})

test('Should try again shortly when a save lands while the copy of Drive is being applied', async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  pc.local.refusals = 1
  await pc.sync.syncNow()
  expect(pc.local.state?.symbol).toBe('KO')
  expect(pc.replaced).toEqual([])
  await pc.fire(3_000)
  expect(pc.local.state?.symbol).toBe('NVDA')
})

test('Should keep working offline and try again with longer waits until it gets through', async () => {
  const { google, pc } = await synced()
  await pc.sync.start()
  google.box.down = 'offline'
  pc.edit('MSFT')
  await pc.fire(3_000)
  expect(await pc.sync.status()).toMatchObject({ sync: 'offline', lastSyncAt: '2026-11-27T12:00:00.000Z' })
  for (const wait of [30_000, 60_000, 120_000, 240_000]) {
    expect(pc.delays()).toEqual([wait, 5 * MINUTE].sort((a, b) => a - b))
    await pc.fire(wait)
  }
  expect(pc.delays()).toEqual([5 * MINUTE, 5 * MINUTE])
  google.box.down = null
  await pc.sync.syncNow()
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
  expect(pc.delays()).toEqual([5 * MINUTE])
  google.box.down = 'offline'
  await pc.sync.syncNow()
  expect(pc.delays()).toEqual([30_000, 5 * MINUTE])
})

test('Should say when Google is not answering and try again', async () => {
  const { google, pc } = await synced()
  google.box.down = 'unavailable'
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'failed' })
  google.box.down = null
  await pc.fire(30_000)
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
})

// Holds the requests to Drive from the given one on, counting from now, until `open` is called.
const holdDrive = (pc: ReturnType<typeof computer>, from = 1) => {
  let open: () => void = () => undefined
  const shut = new Promise<void>((done) => (open = done))
  let calls = 0
  pc.gate.wait = () => ((calls += 1) >= from ? shut : Promise.resolve())
  return async () => {
    open()
    await idle()
  }
}

test('Should not say it is syncing while a look moves nothing', async () => {
  const { pc } = await synced()
  const open = holdDrive(pc)
  await pc.fire(5 * MINUTE)
  pc.clock.at = NOW + MINUTE
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
  await open()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
})

test('Should go on saying it is offline while it tries again', async () => {
  const { google, pc } = await synced()
  google.box.down = 'offline'
  await pc.sync.syncNow()
  const open = holdDrive(pc)
  await pc.fire(30_000)
  expect(await pc.sync.status()).toMatchObject({ sync: 'offline' })
  await open()
  expect(await pc.sync.status()).toMatchObject({ sync: 'offline' })
})

test.each([
  ['an upload', (pc: ReturnType<typeof computer>) => pc.edit('MSFT', NOW + MINUTE)],
  ['a download', (_pc: ReturnType<typeof computer>, google: Google) => google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)],
])('Should say it is syncing once %s has taken a second', async (_name, change) => {
  const { google, pc } = await synced()
  change(pc, google)
  // The first request looks at the file, and the second one moves the settings.
  const open = holdDrive(pc, 2)
  await pc.fire(5 * MINUTE)
  pc.clock.at = NOW + 999
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
  pc.clock.at = NOW + 1_000
  expect(await pc.sync.status()).toMatchObject({ sync: 'syncing' })
  await open()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
})

test('Should count the second of a download together with the upload that follows it', async () => {
  const { google, pc } = await synced()
  // Both sides changed, so this look brings Drive's copy and sends back the two together.
  google.put(driveTextOf(stateWith('KO', { notes: { KO: 'from the other computer' } })), NOW + MINUTE)
  pc.edit('MSFT', NOW + MINUTE)
  const opens: (() => void)[] = []
  pc.gate.wait = () => new Promise<void>((done) => opens.push(done))
  await pc.fire(3_000)
  // The look at the file, then the download, and the upload is the third request.
  opens[0]()
  await idle()
  pc.clock.at = NOW + 600
  opens[1]()
  await idle()
  expect(opens).toHaveLength(3)
  pc.clock.at = NOW + 1_000
  expect(await pc.sync.status()).toMatchObject({ sync: 'syncing' })
  opens[2]()
  await idle()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
})

test('Should stop saying it is syncing when a slow upload fails', async () => {
  const { google, pc } = await synced()
  pc.edit('MSFT', NOW + MINUTE)
  const open = holdDrive(pc, 2)
  await pc.fire(3_000)
  pc.clock.at = NOW + MINUTE
  google.box.down = 'offline'
  await open()
  expect(await pc.sync.status()).toMatchObject({ sync: 'offline' })
})

test('Should say it is syncing from the moment someone asks for a sync', async () => {
  const { pc } = await synced()
  const open = holdDrive(pc)
  const asked = pc.sync.syncNow()
  await idle()
  expect(await pc.sync.status()).toMatchObject({ sync: 'syncing' })
  await open()
  expect(await asked).toMatchObject({ sync: 'idle' })
})

test('Should say it is syncing from the moment the question is answered', async () => {
  const { pc } = await differing()
  const open = holdDrive(pc)
  const answered = choose(pc, 'local')
  await idle()
  expect(await pc.sync.status()).toMatchObject({ sync: 'syncing' })
  await open()
  expect(await answered).toMatchObject({ sync: 'idle' })
})

test('Should get a new access token only when the last one is about to expire', async () => {
  const { google, pc } = await synced()
  pc.clock.at = NOW + 59 * MINUTE - 1
  await pc.sync.syncNow()
  expect(google.refreshes).toEqual([])
  pc.clock.at = NOW + 59 * MINUTE
  await pc.sync.syncNow()
  await pc.sync.syncNow()
  expect(google.refreshes).toEqual(['refresh-secret'])
  expect(pc.tokens.at(-1)).toBe('access-secret-2')
})

test('Should forget a sign-in under way on cancel, and keep an expired account as it was', async () => {
  const google = fakeGoogle()
  const fresh = computer(google, stateWith('KO'))
  await fresh.sync.signIn()
  expect(await fresh.sync.cancelSignIn()).toMatchObject({ sync: 'signedOut', signInUrl: null })
  await expect(fresh.sync.finishSignIn(new URLSearchParams({ code: 'c1', state: 's1' }))).rejects.toSatisfy(
    (error: unknown) => isGoogleError(error) && error.kind === 'invalid_state',
  )
  const { pc } = await expired()
  const record = pc.account.saved
  await pc.sync.signIn()
  expect(await pc.sync.cancelSignIn()).toMatchObject({ sync: 'expired', email: 'ana@example.com', signInUrl: null })
  expect(pc.account.saved).toEqual(record)
})

test('Should tell when Drive last replaced the settings, also after a restart', async () => {
  const { google, pc } = await synced()
  expect(await pc.sync.status()).toMatchObject({ replacedRev: null, replacedAt: null })
  const other = computer(google)
  await other.signIn()
  other.clock.at = NOW + MINUTE
  other.edit('NVDA')
  await other.fire(3_000)
  pc.clock.at = NOW + 2 * MINUTE
  const status = await pc.sync.syncNow()
  expect(status).toMatchObject({ replaced: 'copy', replacedAt: '2026-11-27T12:02:00.000Z' })
  expect(pc.account.saved).toMatchObject({ replacedAt: '2026-11-27T12:02:00.000Z' })
  const restarted = computer(google, pc.local.state, pc.account.saved)
  expect(await restarted.sync.status()).toMatchObject({ replacedRev: status.replacedRev, replacedAt: '2026-11-27T12:02:00.000Z' })
  expect(await pc.sync.signOut()).toMatchObject({ replacedRev: null, replacedAt: null })
})

test('Should use the saved sign-in after a restart', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO')), NOW)
  const pc = computer(google, stateWith('KO'), { email: 'ana@example.com', refreshToken: 'saved-refresh' })
  await pc.sync.start()
  expect(google.refreshes).toEqual(['saved-refresh'])
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', email: 'ana@example.com' })
})

const expired = async () => {
  const { google, pc } = await synced()
  google.box.expired = true
  pc.clock.at = NOW + 61 * MINUTE
  await pc.sync.syncNow()
  return { google, pc }
}

test('Should forget an expired sign-in and say so, without trying again', async () => {
  const { google, pc } = await expired()
  expect(await pc.sync.status()).toMatchObject({ sync: 'expired', email: 'ana@example.com' })
  expect(pc.account.saved).not.toHaveProperty('refreshToken')
  expect(pc.account.saved).toMatchObject({ email: 'ana@example.com', fileId: 'file-1' })
  expect(pc.delays()).toEqual([5 * MINUTE])
  pc.edit('MSFT')
  await pc.fire(3_000)
  expect(google.refreshes).toHaveLength(1)
  expect(google.uploads).toEqual([])
})

test('Should carry on where it was after signing in again to the same account', async () => {
  const { google, pc } = await expired()
  google.box.expired = false
  pc.edit('MSFT')
  await pc.signIn()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
})

test('Should start over after signing in to another account', async () => {
  const { google, pc } = await expired()
  google.box.expired = false
  google.box.email = 'luis@example.com'
  google.put(driveTextOf(stateWith('NVDA')), NOW)
  await pc.signIn()
  expect(pc.account.saved).toEqual({
    email: 'luis@example.com',
    refreshToken: 'refresh-secret',
    folderId: 'folder-1',
    fileId: 'file-1',
  })
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose', email: 'luis@example.com', lastSyncAt: null })
})

test('Should keep nothing when the sign-in does not finish', async () => {
  const google = fakeGoogle()
  const pc = computer(google, stateWith('KO'))
  await pc.sync.signIn()
  await expect(pc.sync.finishSignIn(new URLSearchParams({ error: 'access_denied' }))).rejects.toSatisfy(
    (error: unknown) => isGoogleError(error) && error.kind === 'denied',
  )
  google.box.down = 'unavailable'
  await expect(pc.signIn()).rejects.toSatisfy((error: unknown) => isGoogleError(error) && error.kind === 'unavailable')
  expect(pc.account.saved).toBeNull()
  expect(await pc.sync.status()).toMatchObject({ sync: 'signedOut' })
})

test('Should tell once who has just signed in', async () => {
  const pc = computer(fakeGoogle(), stateWith('KO'))
  expect(pc.sync.takeArrival()).toBeNull()
  await pc.signIn()
  expect(pc.sync.takeArrival()).toBe('ana@example.com')
  expect(pc.sync.takeArrival()).toBeNull()
})

test('Should tell of the latest of two sign-ins nobody has been told of', async () => {
  const google = fakeGoogle()
  const pc = computer(google, stateWith('KO'))
  await pc.signIn()
  google.box.email = 'luis@example.com'
  await pc.signIn()
  expect(pc.sync.takeArrival()).toBe('luis@example.com')
  expect(pc.sync.takeArrival()).toBeNull()
})

test('Should tell of nobody when the sign-in does not finish', async () => {
  const google = fakeGoogle()
  const pc = computer(google, stateWith('KO'))
  await pc.sync.signIn()
  await expect(pc.sync.finishSignIn(new URLSearchParams({ error: 'access_denied' }))).rejects.toThrow('denied')
  google.box.down = 'offline'
  await expect(pc.signIn()).rejects.toThrow('offline')
  google.box.down = null
  pc.account.refuses = true
  await expect(pc.signIn()).rejects.toThrow('disk full')
  expect(pc.sync.takeArrival()).toBeNull()
})

test('Should tell of nobody once signed out', async () => {
  const pc = computer(fakeGoogle(), stateWith('KO'))
  await pc.signIn()
  await pc.sync.signOut()
  expect(pc.sync.takeArrival()).toBeNull()
})

test('Should tell of nobody when signing out while the sign-in is being written down', async () => {
  const pc = computer(fakeGoogle(), stateWith('KO'))
  const written = held()
  pc.account.saving = written.wait
  await pc.sync.signIn()
  const entering = pc.sync.finishSignIn(new URLSearchParams({ code: 'c1', state: 's1' }))
  await idle()
  const signingOut = pc.sync.signOut()
  await idle()
  written.open()
  await Promise.all([entering, signingOut])
  expect(pc.sync.takeArrival()).toBeNull()
  expect(pc.account.saved).toBeNull()
})

test('Should forget the sign-in of this computer on sign-out without telling Google, leaving the file in Drive', async () => {
  const { google, pc } = await synced()
  await pc.sync.start()
  expect(await pc.sync.signOut()).toMatchObject({ sync: 'signedOut', email: null, lastSyncAt: null, replacedRev: null })
  expect(google.revoked).toEqual([])
  expect(pc.account.saved).toBeNull()
  expect(pc.base.saved).toBeNull()
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
  expect(pc.delays()).toEqual([])
  pc.edit('MSFT')
  await pc.fire(3_000)
  expect(google.uploads).toEqual([])
  expect(pc.account.saved).toBeNull()
})

// Two computers with the same account, both signed in.
const twoComputers = async () => {
  const { google, pc: pcA } = await synced()
  const pcB = computer(google, stateWith('KO'))
  await pcB.signIn()
  google.uploads.splice(0)
  return { google, pcA, pcB }
}

test('Should leave the other computers syncing when one signs out', async () => {
  const { google, pcA, pcB } = await twoComputers()
  await pcA.sync.signOut()
  expect(google.revoked).toEqual([])
  pcB.edit('MSFT')
  await pcB.fire(3_000)
  expect(google.uploads).toEqual([driveTextOf(stateWith('MSFT'))])
  // Its access token runs out and it asks for another.
  const before = google.refreshes.length
  pcB.clock.at += 61 * MINUTE
  expect(await pcB.sync.syncNow()).toMatchObject({ sync: 'idle', email: 'ana@example.com' })
  expect(google.refreshes.length).toBeGreaterThan(before)
})

test('Should revoke access for every computer, telling Google first', async () => {
  const { google, pcA, pcB } = await twoComputers()
  expect(await pcA.sync.revokeAccess()).toMatchObject({ sync: 'signedOut', email: null })
  expect(google.revoked).toEqual(['refresh-secret'])
  expect(pcA.account.saved).toBeNull()
  expect(pcA.base.saved).toBeNull()
  pcB.clock.at += 61 * MINUTE
  expect(await pcB.sync.syncNow()).toMatchObject({ sync: 'expired', email: 'ana@example.com' })
  expect(pcB.local.state?.symbol).toBe('KO')
})

test('Should stay signed in when Google cannot be told to revoke', async () => {
  const { google, pc } = await synced()
  google.box.revokeDown = 'offline'
  await expect(pc.sync.revokeAccess()).rejects.toSatisfy((error: unknown) => isGoogleError(error) && error.kind === 'offline')
  expect(pc.account.saved).toMatchObject({ email: 'ana@example.com', refreshToken: 'refresh-secret' })
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', email: 'ana@example.com' })
  expect(google.box.expired).toBe(false)
  pc.edit('MSFT')
  await pc.fire(3_000)
  expect(google.uploads).toEqual([driveTextOf(stateWith('MSFT'))])
})

test('Should not revoke when the sign-in record cannot be read', async () => {
  const { google, pc } = await synced()
  pc.account.failReads = 1
  await expect(pc.sync.revokeAccess()).rejects.toThrow('cannot read')
  expect(google.revoked).toEqual([])
  expect(pc.account.saved).not.toBeNull()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
})

test('Should only sign out when there is no sign-in record at all', async () => {
  const pc = computer(fakeGoogle(), stateWith('KO'))
  expect(await pc.sync.revokeAccess()).toMatchObject({ sync: 'signedOut', email: null })
  expect(pc.account.saved).toBeNull()
})

test('Should only sign out when there is no sign-in left to revoke', async () => {
  const { google, pc } = await expired()
  expect(await pc.sync.revokeAccess()).toMatchObject({ sync: 'signedOut' })
  expect(google.revoked).toEqual([])
  expect(pc.account.saved).toBeNull()
})

test('Should look at Drive again every five minutes after signing back in', async () => {
  const { pc } = await synced()
  await pc.sync.signOut()
  await pc.signIn()
  expect(pc.delays()).toEqual([5 * MINUTE])
})

test('Should neither save the sign-in nor replace the settings once signed out in the middle of a sync', async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  let open: () => void = () => undefined
  const shut = new Promise<void>((done) => (open = done))
  let calls = 0
  pc.gate.wait = () => ((calls += 1) === 2 ? shut : Promise.resolve())
  const syncing = pc.sync.syncNow()
  await idle()
  await pc.sync.signOut()
  open()
  await syncing
  expect(pc.account.saved).toBeNull()
  expect(pc.local.state?.symbol).toBe('KO')
  expect(pc.replaced).toEqual([])
  expect(await pc.sync.status()).toMatchObject({ sync: 'signedOut' })
  expect(pc.delays()).toEqual([])
})

test('Should not write what a sync of the previous account found into the next sign-in', async () => {
  const { google, pc } = await synced()
  const shut = [0, 1].map(() => {
    let open: () => void = () => undefined
    const wait = new Promise<void>((done) => (open = done))
    return { open, wait }
  })
  let calls = 0
  pc.gate.wait = () => {
    calls += 1
    if (calls === 2) return shut[0].wait
    return calls > 3 ? shut[1].wait : Promise.resolve()
  }
  pc.edit('MSFT')
  await pc.fire(3_000)
  await pc.sync.signOut()
  google.box.email = 'luis@example.com'
  await pc.signIn()
  shut[0].open()
  await idle()
  expect(pc.account.saved).toEqual({ email: 'luis@example.com', refreshToken: 'refresh-secret' })
  shut[1].open()
  await idle()
})

const fromNewerDoji = (symbol: string): string =>
  JSON.stringify({ ...(JSON.parse(driveTextOf(stateWith(symbol))) as object), future: 1 }, null, 2)

test('Should take a copy written by a newer doji once, and then leave Drive alone', async () => {
  const { google, pc } = await synced()
  const newer = fromNewerDoji('NVDA')
  google.put(newer, NOW + MINUTE)
  await pc.sync.syncNow()
  for (let cycle = 0; cycle < 3; cycle += 1) {
    pc.clock.at += 5 * MINUTE
    expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', lastSyncAt: new Date(pc.clock.at).toISOString() })
  }
  expect(pc.local.state?.symbol).toBe('NVDA')
  expect(google.uploads).toEqual([])
  expect(google.stored()).toBe(newer)
  expect(pc.replaced).toHaveLength(1)
  expect(pc.copies).toHaveLength(1)
  expect(pc.account.saved).toMatchObject({ syncedHash: hashOf(newer), localHash: hashOf(driveTextOf(stateWith('NVDA'))) })
})

test('Should settle the same way after choosing a copy written by a newer doji', async () => {
  const google = fakeGoogle()
  google.put(fromNewerDoji('NVDA'), NOW - MINUTE)
  const pc = computer(google, stateWith('KO'))
  await pc.signIn()
  await choose(pc, 'drive')
  await pc.sync.syncNow()
  expect(google.uploads).toEqual([])
  expect(pc.replaced).toHaveLength(1)
})

test('Should upload a real change made after taking a copy written by a newer doji', async () => {
  const { google, pc } = await synced()
  google.put(fromNewerDoji('NVDA'), NOW + MINUTE)
  await pc.sync.syncNow()
  pc.edit('TSLA', NOW + 2 * MINUTE)
  await pc.fire(3_000)
  expect(google.uploads).toEqual([fromNewerDoji('TSLA')])
})

test('Should carry on from a record saved without the hash of this computer', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  const record = { email: 'ana@example.com', refreshToken: 'saved-refresh', syncedHash: hashOf(driveTextOf(stateWith('KO'))) }
  const pc = computer(google, stateWith('KO'), record)
  await pc.sync.start()
  expect(pc.local.state?.symbol).toBe('NVDA')
  expect(google.uploads).toEqual([])
})

const held = () => {
  let open: () => void = () => undefined
  const wait = new Promise<void>((done) => (open = done))
  return { open, wait }
}

const watched = <T>(promise: Promise<T>) => {
  const seen = { done: false, value: undefined as T | undefined }
  promise.then((value) => Object.assign(seen, { done: true, value }))
  return seen
}

test('Should bring a newer copy of Drive before saving a change made on stale settings', async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('KO', { notes: { KO: 'from the other computer' } })), NOW + MINUTE)
  pc.clock.at = NOW + 2 * MINUTE
  expect(await pc.change({ symbol: 'MSFT' })).toEqual({ ok: false, reason: 'conflict' })
  expect(pc.local.state).toMatchObject({ symbol: 'KO', notes: { KO: 'from the other computer' } })
  expect(pc.replaced).toEqual([pc.local.state])
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  await pc.fire(3_000)
  expect(google.uploads).toEqual([driveTextOf(stateWith('MSFT', { notes: { KO: 'from the other computer' } }))])
})

test('Should not let the alert monitor of a stale computer undo newer changes', async () => {
  const google = fakeGoogle()
  const expired: HorizontalLine = {
    id: 'a',
    kind: 'hline',
    pane: 'price',
    timeframe: 'D',
    value: 60,
    color: '#FFFFFF',
    width: 2,
    pricedAt: '2026-11-01',
    alert: true,
    alertUntil: '2026-11-26',
  }
  const pc = computer(google, stateWith('KO', { lines: { KO: [expired] } }))
  await pc.signIn()
  google.put(driveTextOf(stateWith('KO', { lines: { KO: [expired] }, notes: { KO: 'newer' } })), NOW + MINUTE)
  pc.clock.at = NOW + 24 * 60 * MINUTE
  const monitor = createAlertMonitor({
    read: pc.saves.read,
    save: pc.saves.save,
    join: () => () => undefined,
    quotes: async () => [],
    announce: () => undefined,
    now: () => new Date(pc.clock.at),
    every: () => () => undefined,
    newId: () => 'event-1',
  })
  await monitor.start()
  await monitor.check({ KO: 55 })
  await idle()
  expect(pc.local.state?.notes).toEqual({ KO: 'newer' })
  expect(pc.local.state?.lines.KO[0]).not.toHaveProperty('alert')
  await pc.fire(3_000)
  const uploaded = JSON.parse(google.stored() as string) as AppState
  expect(uploaded.notes).toEqual({ KO: 'newer' })
  expect(uploaded.lines.KO[0]).not.toHaveProperty('alert')
})

test('Should save at once while Drive was looked at less than a minute ago', async () => {
  const { pc } = await synced()
  const asked = pc.tokens.length
  pc.clock.at = NOW + MINUTE - 1
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  expect(pc.tokens).toHaveLength(asked)
  pc.clock.at = NOW + MINUTE
  expect(await pc.change({ symbol: 'NVDA' })).toMatchObject({ ok: true })
  expect(pc.tokens.length).toBeGreaterThan(asked)
})

test('Should save at once while signed out or while the sign-in expired', async () => {
  const signedOut = computer(fakeGoogle(), stateWith('KO'))
  expect(await signedOut.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  expect(signedOut.tokens).toEqual([])
  const { google, pc } = await expired()
  pc.clock.at += 10 * MINUTE
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  pc.sync.freshen()
  await idle()
  expect(google.refreshes).toHaveLength(1)
})

test('Should save at once while the person has not chosen a copy', async () => {
  const { pc } = await differing()
  const asked = pc.tokens.length
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  pc.sync.freshen()
  await idle()
  expect(pc.tokens).toHaveLength(asked)
})

test('Should count the first-time question as a look at Drive', async () => {
  const { google, pc } = await differing()
  pc.clock.at = NOW + 30_000
  await choose(pc, 'drive')
  google.put(driveTextOf(stateWith('TSLA')), NOW + MINUTE)
  const asked = pc.tokens.length
  pc.clock.at = NOW + MINUTE - 1
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  expect(pc.tokens).toHaveLength(asked)
  pc.clock.at = NOW + MINUTE
  expect(await pc.change({ symbol: 'AAPL' })).toEqual({ ok: false, reason: 'conflict' })
})

test('Should save after five seconds when Drive does not answer', async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  const drive = held()
  pc.gate.wait = () => drive.wait
  pc.clock.at = NOW + 2 * MINUTE
  const saving = watched(pc.change({ symbol: 'MSFT' }))
  await idle()
  expect(saving.done).toBe(false)
  await pc.fire(5_000)
  expect(saving).toMatchObject({ done: true, value: { ok: true } })
  expect(pc.local.state?.symbol).toBe('MSFT')
  drive.open()
  await idle()
})

test('Should stop counting the seconds once Drive has answered', async () => {
  const { pc } = await synced()
  pc.clock.at = NOW + 2 * MINUTE
  await pc.change({ symbol: 'MSFT' })
  expect(pc.delays()).toEqual([3_000, 5 * MINUTE])
})

test('Should wait for the look at Drive that is already under way', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  const record = { email: 'ana@example.com', refreshToken: 'saved-refresh', syncedHash: hashOf(driveTextOf(stateWith('KO'))) }
  const pc = computer(google, stateWith('KO'), record)
  const drive = held()
  pc.gate.wait = () => drive.wait
  const starting = pc.sync.start()
  await idle()
  const saving = watched(pc.change({ symbol: 'MSFT' }))
  await idle()
  expect(saving.done).toBe(false)
  drive.open()
  await starting
  await idle()
  expect(saving).toMatchObject({ done: true, value: { ok: false, reason: 'conflict' } })
  expect(pc.local.state?.symbol).toBe('NVDA')
})

test('Should look at Drive before saving right after signing in again, however recent the last look', async () => {
  const { pc } = await synced()
  await pc.sync.signOut()
  const drive = held()
  let calls = 0
  pc.gate.wait = () => ((calls += 1) > 1 ? drive.wait : Promise.resolve())
  await pc.signIn()
  const saving = watched(pc.change({ symbol: 'MSFT' }))
  await idle()
  expect(saving.done).toBe(false)
  drive.open()
  await idle()
  expect(saving.done).toBe(true)
})

test('Should save while Drive cannot be reached, trying it no more than every five seconds', async () => {
  const { google, pc } = await synced()
  google.box.down = 'offline'
  const asked = pc.tokens.length
  pc.clock.at = NOW + 2 * MINUTE
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  expect(pc.tokens).toHaveLength(asked + 1)
  pc.clock.at += 4_999
  expect(await pc.change({ symbol: 'NVDA' })).toMatchObject({ ok: true })
  expect(pc.tokens).toHaveLength(asked + 1)
  pc.clock.at += 1
  expect(await pc.change({ symbol: 'TSLA' })).toMatchObject({ ok: true })
  expect(pc.tokens).toHaveLength(asked + 2)
})

test('Should still save when the sync record cannot be written', async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('KO')), NOW + MINUTE)
  google.box.expired = true
  pc.account.refuses = true
  pc.clock.at = NOW + 61 * MINUTE
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
})

test('Should look at Drive in the background at most once a minute, without making anyone wait', async () => {
  const { google, pc } = await synced()
  const asked = pc.tokens.length
  pc.clock.at = NOW + MINUTE - 1
  pc.sync.freshen()
  await idle()
  expect(pc.tokens).toHaveLength(asked)
  google.put(driveTextOf(stateWith('NVDA')), NOW + 30_000)
  const drive = held()
  pc.gate.wait = () => drive.wait
  pc.clock.at = NOW + MINUTE
  expect(pc.sync.freshen()).toBeUndefined()
  pc.sync.freshen()
  await idle()
  pc.clock.at = NOW + 3 * MINUTE
  pc.sync.freshen()
  await idle()
  expect(pc.tokens).toHaveLength(asked + 1)
  expect(pc.local.state?.symbol).toBe('KO')
  drive.open()
  await idle()
  expect(pc.local.state?.symbol).toBe('NVDA')
  expect(pc.tokens).toHaveLength(asked + 2)
  const taken = pc.tokens.length
  pc.sync.freshen()
  await idle()
  expect(pc.tokens).toHaveLength(taken)
  pc.clock.at += MINUTE
  pc.sync.freshen()
  pc.sync.freshen()
  await idle()
  expect(pc.tokens).toHaveLength(taken + 1)
})

test('Should not count a download that a save refused as a look at Drive', async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  pc.local.refusals = 1
  const drive = held()
  pc.gate.wait = () => drive.wait
  pc.clock.at = NOW + 2 * MINUTE
  const syncing = pc.sync.syncNow()
  await idle()
  pc.clock.at += 30_000
  drive.open()
  await syncing
  expect(pc.local.state?.symbol).toBe('KO')
  pc.clock.at = NOW + 3 * MINUTE
  pc.sync.freshen()
  await idle()
  expect(pc.local.state?.symbol).toBe('NVDA')
})

const failedQuickly = async () => {
  const { google, pc } = await synced()
  google.box.down = 'offline'
  pc.clock.at = NOW + 2 * MINUTE
  pc.sync.freshen()
  await idle()
  google.box.down = null
  return { google, pc }
}

test('Should look again before a save five seconds after a quick failure, as when a computer wakes', async () => {
  const { google, pc } = await failedQuickly()
  google.put(driveTextOf(stateWith('KO', { notes: { KO: 'from the other computer' } })), NOW + MINUTE)
  pc.clock.at += 5_000
  expect(await pc.change({ symbol: 'MSFT' })).toEqual({ ok: false, reason: 'conflict' })
  expect(pc.local.state).toMatchObject({ symbol: 'KO', notes: { KO: 'from the other computer' } })
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  await pc.fire(3_000)
  expect(google.uploads).toEqual([driveTextOf(stateWith('MSFT', { notes: { KO: 'from the other computer' } }))])
})

test('Should neither look again nor delay a save right after a quick failure', async () => {
  const { pc } = await failedQuickly()
  const asked = pc.tokens.length
  const drive = held()
  pc.gate.wait = () => drive.wait
  pc.clock.at += 2_000
  const saving = watched(pc.change({ symbol: 'MSFT' }))
  await idle()
  expect(saving).toMatchObject({ done: true, value: { ok: true } })
  expect(pc.tokens).toHaveLength(asked)
})

test.each([
  ['offline', 999, 1],
  ['unavailable', 999, 1],
  ['offline', 1_000, 0],
  ['unavailable', 1_000, 0],
] as const)('Should count an %s failure after %i ms as quick only under a second', async (kind, took, looks) => {
  const { google, pc } = await synced()
  const drive = held()
  pc.gate.wait = () => drive.wait
  google.box.down = kind
  pc.clock.at = NOW + 2 * MINUTE
  pc.sync.freshen()
  await idle()
  pc.clock.at += took
  drive.open()
  await idle()
  const asked = pc.tokens.length
  pc.clock.at += 5_000
  await pc.change({ symbol: 'MSFT' })
  expect(pc.tokens).toHaveLength(asked + looks)
})

test('Should make saves wait for a Drive that is slow to fail only once a minute', async () => {
  const { google, pc } = await synced()
  const drive = held()
  pc.gate.wait = () => drive.wait
  google.box.down = 'offline'
  pc.clock.at = NOW + 2 * MINUTE
  const saving = watched(pc.change({ symbol: 'MSFT' }))
  await idle()
  pc.clock.at += 5_000
  await pc.fire(5_000)
  expect(saving.done).toBe(true)
  pc.clock.at += 3_000
  drive.open()
  await idle()
  pc.gate.wait = () => Promise.resolve()
  const asked = pc.tokens.length
  pc.clock.at += 10_000
  await pc.change({ symbol: 'NVDA' })
  expect(pc.tokens).toHaveLength(asked)
  pc.clock.at += 51_000
  await pc.change({ symbol: 'TSLA' })
  expect(pc.tokens).toHaveLength(asked + 1)
})

test('Should keep the looks in the background a minute apart after a quick failure', async () => {
  const { pc } = await failedQuickly()
  const asked = pc.tokens.length
  pc.clock.at += MINUTE - 1
  pc.sync.freshen()
  await idle()
  expect(pc.tokens).toHaveLength(asked)
  pc.clock.at += 1
  pc.sync.freshen()
  await idle()
  expect(pc.tokens).toHaveLength(asked + 1)
})

test('Should forget a quick failure once this computer and Drive have been compared again', async () => {
  const { google, pc } = await failedQuickly()
  await pc.sync.syncNow()
  google.put(driveTextOf(stateWith('NVDA')), NOW + 3 * MINUTE)
  pc.clock.at += 2 * MINUTE
  pc.local.refusals = 1
  await pc.sync.syncNow()
  const asked = pc.tokens.length
  pc.clock.at += 5_000
  await pc.change({ symbol: 'MSFT' })
  expect(pc.tokens).toHaveLength(asked)
})

test('Should forget a quick failure on signing in again', async () => {
  const { google, pc } = await failedQuickly()
  google.put(driveTextOf(stateWith('NVDA')), NOW + 3 * MINUTE)
  pc.local.refusals = 1
  await pc.signIn()
  const asked = pc.tokens.length
  pc.clock.at += 5_000
  await pc.change({ symbol: 'MSFT' })
  expect(pc.tokens).toHaveLength(asked)
})

test('Should not count a failure of this computer as a quick failure of Drive', async () => {
  const { pc } = await synced()
  pc.account.refuses = true
  pc.clock.at = NOW + 2 * MINUTE
  pc.sync.freshen()
  await idle()
  const asked = pc.tokens.length
  pc.clock.at += 5_000
  await pc.change({ symbol: 'MSFT' })
  expect(pc.tokens).toHaveLength(asked)
})

// What the real store reports for a settings file that holds no readable settings: no time of change, and the defaults.
const breakSettings = (pc: ReturnType<typeof computer>): void => {
  pc.local.state = null
  pc.local.changedAt = null
}

test('Should bring the copy of Drive back to a computer whose settings can no longer be read', async () => {
  const { google, pc } = await synced()
  breakSettings(pc)
  await pc.sync.syncNow()
  expect(google.uploads).toEqual([])
  expect(pc.local.state?.symbol).toBe('KO')
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
})

test('Should ask before anything saved over unreadable settings while offline replaces the copy of Drive', async () => {
  const { google, pc } = await synced()
  breakSettings(pc)
  google.box.down = 'offline'
  pc.clock.at = NOW + 2 * MINUTE
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  google.box.down = null
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
})

test('Should not take its own uploads for news when Drive sums them its own way', async () => {
  const google = fakeGoogle()
  google.box.checksum = 'drive:'
  const { pc } = await synced(google)
  pc.edit('MSFT')
  await pc.fire(3_000)
  await pc.sync.syncNow()
  await pc.sync.syncNow()
  expect(pc.replaced).toEqual([])
  expect(pc.copies).toEqual([])
  expect(google.uploads).toEqual([driveTextOf(stateWith('MSFT'))])
})

test('Should keep the copy of Drive here before uploading over it when this computer is chosen', async () => {
  const { google, pc } = await differing()
  const theirs = google.stored()
  await choose(pc, 'local')
  expect(pc.kept).toEqual([theirs])
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
})

test('Should keep the copy of Drive here at once when this computer is chosen offline', async () => {
  const { google, pc } = await differing()
  const theirs = google.stored()
  google.box.down = 'offline'
  await choose(pc, 'local')
  expect(pc.kept).toEqual([theirs])
})

test('Should upload nothing and go on asking when the copy of Drive cannot be kept here', async () => {
  const { google, pc } = await differing()
  pc.local.keepFails = true
  await expect(choose(pc, 'local')).rejects.toThrow('disk full')
  expect(google.uploads).toEqual([])
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  pc.local.keepFails = false
  await choose(pc, 'local')
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
})

test('Should not carry an answer into a sign-in made while the copy of Drive was still being kept', async () => {
  const { google, pc } = await differing()
  const disk = held()
  pc.local.keeping = disk.wait
  const choosing = choose(pc, 'local')
  await idle()
  await pc.sync.signOut()
  await pc.signIn()
  disk.open()
  await choosing
  await idle()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
})

test('Should ask, not upload, when settings that were unreadable are written while Drive is being looked at', async () => {
  const { google, pc } = await synced()
  breakSettings(pc)
  const drive = held()
  pc.gate.wait = () => drive.wait
  const syncing = pc.sync.syncNow()
  await idle()
  pc.edit('MSFT')
  drive.open()
  await syncing
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
})

test.each(['local', 'drive'] as const)('Should apply nothing when the copy answered about (%s) is no longer the one asked about', async (keep) => {
  const { google, pc } = await differing()
  const shown = (await pc.sync.status()).choice?.id as string
  google.put(driveTextOf(stateWith('TSLA')), NOW + MINUTE)
  const refreshing = pc.sync.syncNow()
  const status = await pc.sync.choose(keep, shown)
  await refreshing
  expect(status).toMatchObject({ sync: 'choose' })
  expect(status.choice?.id).not.toBe(shown)
  expect(pc.local.state?.symbol).toBe('KO')
  expect(pc.kept).toEqual([])
  expect(google.uploads).toEqual([])
  await pc.sync.choose(keep, status.choice?.id as string)
  expect(pc.local.state?.symbol).toBe(keep === 'drive' ? 'TSLA' : 'KO')
})

const asked = async (pc: ReturnType<typeof computer>): Promise<string> => (await pc.sync.status()).choice?.id as string

test('Should not apply the answer to a question that showed other settings of this computer', async () => {
  const { google, pc } = await differing()
  const first = await asked(pc)
  breakSettings(pc)
  google.box.down = 'offline'
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  google.box.down = null
  await pc.sync.syncNow()
  const status = await pc.sync.choose('local', first)
  expect(status).toMatchObject({ sync: 'choose' })
  expect(status.choice?.id).not.toBe(first)
  expect(pc.kept).toEqual([])
  expect(google.uploads).toEqual([])
  expect(await pc.sync.choose('local', status.choice?.id as string)).toMatchObject({ sync: 'idle' })
  expect(pc.kept).toEqual([driveTextOf(stateWith('NVDA'))])
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
})

test('Should ask under a new id once a change here has been seen', async () => {
  const { google, pc } = await differing()
  const first = await asked(pc)
  pc.edit('MSFT')
  await pc.fire(3_000)
  const status = await pc.sync.choose('drive', first)
  expect(status).toMatchObject({ sync: 'choose' })
  expect(status.choice?.id).not.toBe(first)
  expect(pc.local.state?.symbol).toBe('MSFT')
  expect(google.uploads).toEqual([])
})

test('Should go on asking under the same id while both copies stay as shown', async () => {
  const { pc } = await differing()
  const first = await asked(pc)
  pc.clock.at = NOW + 5 * MINUTE
  await pc.fire(5 * MINUTE)
  expect(await asked(pc)).toBe(first)
  expect(await pc.sync.choose('drive', first)).toMatchObject({ sync: 'idle' })
})

test('Should send nothing to Drive with a token that arrived after signing out', async () => {
  const { google, pc } = await synced()
  const asked = pc.tokens.length
  const token = held()
  pc.holdRefresh(() => token.wait)
  pc.clock.at = NOW + 61 * MINUTE
  pc.edit('MSFT')
  await pc.fire(3_000)
  await pc.sync.signOut()
  token.open()
  await idle()
  expect(pc.tokens).toHaveLength(asked)
  expect(google.uploads).toEqual([])
})

test('Should not sign back in from a Google page left open when signing out', async () => {
  const pc = computer(fakeGoogle(), stateWith('KO'))
  await pc.sync.signIn()
  expect(await pc.sync.signOut()).toMatchObject({ sync: 'signedOut', signInUrl: null })
  await expect(pc.sync.finishSignIn(new URLSearchParams({ code: 'c1', state: 's1' }))).rejects.toSatisfy(
    (error) => isGoogleError(error) && error.kind === 'invalid_state',
  )
  expect(await pc.sync.status()).toMatchObject({ sync: 'signedOut', email: null })
  expect(pc.account.saved).toBeNull()
})

test('Should bring the copy of Drive back before saving over settings lost since a look just made', async () => {
  const { google, pc } = await synced()
  breakSettings(pc)
  pc.clock.at = NOW + 1_000
  expect(await pc.change({ symbol: 'MSFT' })).toEqual({ ok: false, reason: 'conflict' })
  expect(pc.local.state?.symbol).toBe('KO')
  expect(google.uploads).toEqual([])
})

test('Should ask before uploading what was saved offline over settings lost since a look just made', async () => {
  const { google, pc } = await synced()
  breakSettings(pc)
  google.box.down = 'offline'
  pc.clock.at = NOW + 1_000
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  google.box.down = null
  await pc.fire(3_000)
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
  expect(google.uploads).toEqual([])
})

test('Should ask after lost settings were saved over, though the sync record could not be written then', async () => {
  const { google, pc } = await synced()
  breakSettings(pc)
  pc.account.refuses = true
  google.box.down = 'offline'
  pc.clock.at = NOW + 1_000
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  pc.account.refuses = false
  google.box.down = null
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
})

test('Should ask, not upload, when settings are lost while a look waits for Drive and something is saved over them', async () => {
  const { google, pc, drive, waited, atOnce } = await hanging()
  pc.sync.freshen()
  await idle()
  breakSettings(pc)
  expect(await atOnce('MSFT')).toBe(false)
  await waited(5_000)
  drive.open()
  await idle()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
})

test('Should ask before the next upload when settings are lost while an upload is under way', async () => {
  const { google, pc } = await synced()
  const drive = held()
  let calls = 0
  pc.gate.wait = () => ((calls += 1) === 2 ? drive.wait : Promise.resolve())
  pc.edit('MSFT')
  await pc.fire(3_000)
  breakSettings(pc)
  pc.clock.at = NOW + 1_000
  const saving = watched(pc.change({ symbol: 'NVDA' }))
  await idle()
  await pc.fire(4_000)
  expect(saving.done).toBe(true)
  drive.open()
  await idle()
  await pc.fire(3_000)
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([driveTextOf(stateWith('MSFT'))])
})

test('Should ask nothing after a second save met the settings that were being brought back', async () => {
  const { google, pc } = await synced()
  const drive = held()
  pc.gate.wait = () => drive.wait
  breakSettings(pc)
  pc.clock.at = NOW + 1_000
  const first = watched(pc.change({ symbol: 'MSFT' }))
  await idle()
  const second = watched(pc.change({ symbol: 'NVDA' }))
  await idle()
  drive.open()
  await idle()
  expect([first.value, second.value]).toEqual([
    { ok: false, reason: 'conflict' },
    { ok: false, reason: 'conflict' },
  ])
  expect(await pc.change({ symbol: 'TSLA' })).toMatchObject({ ok: true })
  await pc.fire(3_000)
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.stored()).toBe(driveTextOf(stateWith('TSLA')))
})

test('Should ask nothing when a new computer is first changed while its empty Drive is still being looked at', async () => {
  const google = fakeGoogle()
  const pc = computer(google)
  const drive = held()
  let calls = 0
  pc.gate.wait = () => ((calls += 1) === 4 ? drive.wait : Promise.resolve())
  await pc.signIn()
  pc.clock.at = NOW + 1_000
  const saving = watched(pc.change({ symbol: 'MSFT' }))
  await idle()
  await pc.fire(4_000)
  expect(saving.done).toBe(true)
  drive.open()
  await idle()
  await pc.fire(3_000)
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
})

test('Should ask nothing at the first change on a computer that signed in with no settings', async () => {
  const google = fakeGoogle()
  const pc = computer(google)
  await pc.signIn()
  pc.clock.at = NOW + 1_000
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  await pc.fire(3_000)
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
})

test('Should compare the settings with the time of change seen together with them', async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  pc.edit('MSFT', NOW + 2 * MINUTE)
  pc.local.reportedTime = NOW - MINUTE
  await pc.sync.syncNow()
  expect(pc.local.state?.symbol).toBe('MSFT')
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
})

test.each([
  [
    'offline',
    async (google: Google, pc: ReturnType<typeof computer>) => {
      google.box.down = 'offline'
      expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
      google.box.down = null
    },
  ],
  [
    'not answering',
    async (_google: Google, pc: ReturnType<typeof computer>) => {
      const drive = held()
      pc.gate.wait = () => drive.wait
      const saving = watched(pc.change({ symbol: 'MSFT' }))
      await idle()
      await pc.fire(5_000)
      expect(saving).toMatchObject({ done: true, value: { ok: true } })
      drive.open()
      await idle()
    },
  ],
])('Should upload the first change of a new computer without asking, made while Drive is %s', async (_name, change) => {
  const google = fakeGoogle()
  const pc = computer(google)
  await pc.signIn()
  pc.clock.at = NOW + 1_000
  await change(google, pc)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
})

test('Should upload an edit made after choosing this computer while offline', async () => {
  const { google, pc } = await differing()
  google.box.down = 'offline'
  await choose(pc, 'local')
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  google.box.down = null
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
})

test.each([
  ['it downloaded', null],
  ['it found the same as in Drive', stateWith('NVDA')],
])('Should record the lineage of the settings %s', async (_name, initial) => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('NVDA')), NOW - MINUTE)
  const pc = computer(google, initial)
  if (initial) pc.local.lineage = 'mine'
  await pc.signIn()
  expect(pc.local.lineage).toBe(initial ? 'mine' : 'lineage-1')
  expect(pc.account.saved).toMatchObject({ lineage: pc.local.lineage })
})

test('Should record the lineage of the settings it uploads', async () => {
  const { pc } = await synced()
  pc.local.lineage = 'mine'
  pc.account.saved = { ...(pc.account.saved as object), lineage: 'mine' }
  pc.edit('MSFT')
  await pc.fire(3_000)
  expect(pc.account.saved).toMatchObject({ lineage: 'mine' })
})

test('Should record that there were no settings here to compare, once they are gone, and upload nothing', async () => {
  const { google, pc } = await synced()
  breakSettings(pc)
  google.files[0].trashed = true
  await pc.sync.syncNow()
  expect(google.uploads).toEqual([])
  expect(google.files).toHaveLength(1)
  expect(pc.account.saved).toMatchObject({ lineage: 'none' })
  expect(pc.account.saved).not.toHaveProperty('syncedHash')
  expect(pc.account.saved).not.toHaveProperty('localHash')
  expect(pc.account.saved).not.toHaveProperty('fileId')
})

test('Should record that there were no settings here when Drive already held the default ones', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(normalizeState(null)), NOW - MINUTE)
  const pc = computer(google)
  await pc.signIn()
  expect(pc.account.saved).toMatchObject({ lineage: 'none' })
  expect(google.uploads).toEqual([])
})

test('Should upload without asking the first edit of a computer that had no settings at the last sync', async () => {
  const google = fakeGoogle()
  const pc = computer(google)
  await pc.signIn()
  expect(pc.account.saved).toMatchObject({ lineage: 'none' })
  pc.edit('MSFT', NOW + MINUTE)
  await pc.fire(3_000)
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
})

// A computer as doji left it before lineages: a record without one, over settings that keep none.
const fromBeforeLineages = () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO')), NOW - 2 * MINUTE)
  const hash = hashOf(driveTextOf(stateWith('KO')))
  const record = { email: 'ana@example.com', refreshToken: 'saved-refresh', syncedHash: hash, localHash: hash }
  return { google, pc: computer(google, stateWith('KO'), record) }
}

test('Should upload an edit without asking after a sync recorded before lineages', async () => {
  const { google, pc } = fromBeforeLineages()
  pc.edit('MSFT')
  await pc.fire(3_000)
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.uploads).toEqual([driveTextOf(stateWith('MSFT'))])
  expect(pc.account.saved).toMatchObject({ lineage: '' })
})

test('Should ask when settings are lost and saved over before the first sync since lineages', async () => {
  const { google, pc } = fromBeforeLineages()
  google.box.down = 'offline'
  breakSettings(pc)
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  google.box.down = null
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
})

test('Should bring the copy of Drive back to settings found missing at the first sync since lineages', async () => {
  const { google, pc } = fromBeforeLineages()
  breakSettings(pc)
  await pc.sync.syncNow()
  expect(pc.local.state?.symbol).toBe('KO')
  expect(google.uploads).toEqual([])
})

test('Should ask about settings of another lineage than the ones last synced, however they got here', async () => {
  const { google, pc } = await synced()
  pc.edit('MSFT')
  pc.local.lineage = 'another'
  await pc.fire(3_000)
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
})

// A sync under way that has begun to replace the settings of this computer with a newer copy of Drive.
const replacingNow = async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  let open: () => void = () => undefined
  let fail: () => void = () => undefined
  pc.local.replacing = new Promise<void>((done, reject) => {
    open = done
    fail = () => reject(new Error('disk full'))
  })
  const syncing = pc.sync.syncNow()
  await idle()
  return { google, pc, syncing, open, fail }
}

test('Should finish replacing the settings before signing out, so that nothing changes once signed out', async () => {
  const { pc, syncing, open } = await replacingNow()
  const leaving = watched(pc.sync.signOut())
  await idle()
  expect(leaving.done).toBe(false)
  open()
  await syncing
  await idle()
  expect(leaving.value).toMatchObject({ sync: 'signedOut', replacedRev: null })
  expect(pc.local.state?.symbol).toBe('NVDA')
  expect(pc.account.saved).toBeNull()
})

test('Should finish replacing the settings before another account signs in', async () => {
  const { google, pc, syncing, open } = await replacingNow()
  google.box.email = 'bo@example.com'
  await pc.sync.signIn()
  const entering = watched(pc.sync.finishSignIn(new URLSearchParams({ code: 'c2', state: 's1' })).then(() => true))
  await idle()
  expect(entering.done).toBe(false)
  expect(pc.account.saved).toMatchObject({ email: 'ana@example.com' })
  open()
  await syncing
  await idle()
  expect(entering.done).toBe(true)
  expect(pc.local.state?.symbol).toBe('NVDA')
  expect(pc.account.saved).toMatchObject({ email: 'bo@example.com' })
})

test('Should still sign out when the settings being replaced cannot be written', async () => {
  const { pc, syncing, fail } = await replacingNow()
  const leaving = watched(pc.sync.signOut())
  await idle()
  fail()
  await syncing
  await idle()
  expect(leaving.value).toMatchObject({ sync: 'signedOut' })
  expect(pc.account.saved).toBeNull()
  expect(pc.local.state?.symbol).toBe('KO')
})

// A sign-out whose record is still being deleted.
const leaving = (pc: ReturnType<typeof computer>) => {
  const record = held()
  pc.account.clearing = record.wait
  return { done: watched(pc.sync.signOut()), forgotten: record.open }
}

test.each([
  ['a newer copy in Drive', (google: Google) => google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)],
  ['a change to upload', (_google: Google, pc: ReturnType<typeof computer>) => pc.edit('MSFT', NOW + MINUTE)],
])('Should start no look once signing out has begun, though one was queued and there is %s', async (_name, arrange) => {
  const { google, pc } = await synced()
  const drive = held()
  let calls = 0
  pc.gate.wait = () => ((calls += 1) === 1 ? drive.wait : Promise.resolve())
  const underway = pc.sync.syncNow()
  await idle()
  arrange(google, pc)
  const queued = pc.sync.syncNow()
  const before = pc.local.state
  const { done, forgotten } = leaving(pc)
  await idle()
  const looked = pc.tokens.length
  drive.open()
  await idle()
  expect(pc.local.state).toBe(before)
  expect(pc.replaced).toEqual([])
  expect(google.uploads).toEqual([])
  expect(google.refreshes).toEqual([])
  expect(pc.tokens).toHaveLength(looked)
  forgotten()
  await Promise.all([underway, queued])
  await idle()
  expect(done.value).toMatchObject({ sync: 'signedOut', replacedRev: null })
})

test('Should save at once while signing out, without a look at Drive', async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  pc.clock.at = NOW + 2 * MINUTE
  const { done, forgotten } = leaving(pc)
  await idle()
  const looked = pc.tokens.length
  const saving = watched(pc.change({ symbol: 'MSFT' }))
  await idle()
  expect(saving).toMatchObject({ done: true, value: { ok: true } })
  expect(pc.local.state?.symbol).toBe('MSFT')
  expect(pc.tokens).toHaveLength(looked)
  expect(google.refreshes).toEqual([])
  forgotten()
  await idle()
  expect(done.value).toMatchObject({ sync: 'signedOut' })
  expect(pc.replaced).toEqual([])
})

test('Should sync as before once signed in again after signing out', async () => {
  const { google, pc } = await synced()
  await pc.sync.signOut()
  await pc.signIn()
  pc.edit('MSFT', NOW + MINUTE)
  await pc.fire(3_000)
  expect(google.uploads).toEqual([driveTextOf(stateWith('MSFT'))])
})

// A sign-out whose record cannot be deleted, failing when asked to.
const failingToLeave = (pc: ReturnType<typeof computer>) => {
  let fail: () => void = () => undefined
  pc.account.clearing = new Promise<void>((_done, reject) => (fail = () => reject(new Error('disk full'))))
  const refused = expect(pc.sync.signOut()).rejects.toThrow('disk full')
  return { refused, fail: () => (fail(), refused) }
}

test('Should keep syncing when signing out cannot delete the sign-in', async () => {
  const { google, pc } = await synced()
  pc.edit('MSFT', NOW + MINUTE)
  const { fail } = failingToLeave(pc)
  await idle()
  await fail()
  await idle()
  // The change still waiting goes up, and Drive is looked at every five minutes again.
  expect(google.uploads).toEqual([driveTextOf(stateWith('MSFT'))])
  expect(pc.delays()).toEqual([5 * MINUTE])
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', email: 'ana@example.com' })
  expect(google.revoked).toEqual([])
})

test('Should start nothing when a sign-out fails while another one is under way', async () => {
  const { google, pc } = await synced()
  pc.edit('MSFT', NOW + MINUTE)
  const { fail } = failingToLeave(pc)
  await idle()
  const { done, forgotten } = leaving(pc)
  await idle()
  const looked = pc.tokens.length
  await fail()
  await pc.sync.syncNow()
  await idle()
  expect(pc.tokens).toHaveLength(looked)
  expect(google.uploads).toEqual([])
  forgotten()
  await idle()
  expect(done.value).toMatchObject({ sync: 'signedOut' })
  expect(pc.account.saved).toBeNull()
  expect(pc.delays()).toEqual([])
})

test('Should not sign in from a Google page that comes back while signing out', async () => {
  const { pc, syncing, open } = await replacingNow()
  await pc.sync.signIn()
  const signingOut = watched(pc.sync.signOut())
  await idle()
  const entering = expect(pc.sync.finishSignIn(new URLSearchParams({ code: 'c2', state: 's1' }))).rejects.toSatisfy(
    (error) => isGoogleError(error) && error.kind === 'invalid_state',
  )
  await idle()
  open()
  await entering
  await syncing
  await idle()
  expect(signingOut.value).toMatchObject({ sync: 'signedOut' })
  expect(pc.account.saved).toBeNull()
})

// Settings lost, and something saved over them, somewhere between asking the question and acting on its answer.
const loseAndSave = async (pc: ReturnType<typeof computer>) => {
  breakSettings(pc)
  return pc.change({ symbol: 'MSFT' })
}

test.each([
  [
    'after the answer, before Drive could be reached',
    async () => {
      const { google, pc } = await differing()
      google.box.down = 'offline'
      await choose(pc, 'local')
      await loseAndSave(pc)
      google.box.down = null
      await pc.sync.syncNow()
      return { google, pc }
    },
  ],
  [
    'while the question waits',
    async () => {
      const { google, pc } = await differing()
      await loseAndSave(pc)
      await choose(pc, 'local')
      return { google, pc }
    },
  ],
  [
    'while the copy of Drive is being kept',
    async () => {
      const { google, pc } = await differing()
      const disk = held()
      pc.local.keeping = disk.wait
      const answering = choose(pc, 'local')
      await idle()
      await loseAndSave(pc)
      disk.open()
      await answering
      return { google, pc }
    },
  ],
  [
    'while the question was being asked',
    async () => {
      const google = fakeGoogle()
      google.put(driveTextOf(stateWith('NVDA')), NOW - 2 * MINUTE)
      const pc = computer(google, stateWith('KO', { rev: 4 }))
      const download = held()
      let calls = 0
      pc.gate.wait = () => ((calls += 1) === 4 ? download.wait : Promise.resolve())
      await pc.signIn()
      const saving = loseAndSave(pc)
      await idle()
      await pc.fire(5_000)
      await saving
      download.open()
      await idle()
      await choose(pc, 'local')
      return { google, pc }
    },
  ],
])('Should ask again, not upload, when settings are lost %s', async (_when, scenario) => {
  const { google, pc } = await scenario()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
  expect(google.stored()).toBe(driveTextOf(stateWith('NVDA')))
  // Asked about what is here now, the same answer counts.
  expect(await choose(pc, 'local')).toMatchObject({ sync: 'idle' })
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
})

test('Should ask after lost settings were saved over while the sync record could not be read', async () => {
  const { google, pc } = await synced()
  pc.account.failReads = Infinity
  breakSettings(pc)
  pc.clock.at = NOW + 1_000
  expect(await pc.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  pc.account.failReads = 0
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
})

test('Should not take a record that cannot be read for a sign-in that ended', async () => {
  const pc = computer(fakeGoogle(), stateWith('KO'), { email: 'ana@example.com', refreshToken: 'saved-refresh' })
  pc.account.beforeToken = () => {
    pc.account.beforeToken = () => undefined
    pc.account.failReads = 1
  }
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'failed' })
  expect(pc.account.saved).toMatchObject({ refreshToken: 'saved-refresh' })
})

// A computer whose Drive stops answering: every look hangs until released.
const hanging = async () => {
  const { google, pc } = await synced()
  const drive = held()
  pc.gate.wait = () => drive.wait
  pc.clock.at = NOW + 2 * MINUTE
  const waited = async (ms: number) => {
    pc.clock.at += ms
    await pc.fire(ms)
  }
  const atOnce = async (symbol: string) => {
    const saving = watched(pc.change({ symbol }))
    await idle()
    return saving.done
  }
  return { google, pc, drive, waited, atOnce }
}

test('Should not make saves wait for a minute once one has waited for Drive in vain', async () => {
  const { google, pc, drive, waited, atOnce } = await hanging()
  google.put(driveTextOf(stateWith('NVDA')), NOW + 3 * MINUTE)
  pc.local.refusals = 1
  expect(await atOnce('MSFT')).toBe(false)
  await waited(5_000)
  drive.open()
  await idle()
  const next = held()
  pc.gate.wait = () => next.wait
  await pc.fire(3_000)
  pc.clock.at += 1_000
  expect(await atOnce('TSLA')).toBe(true)
})

test('Should make a save wait only what is left of the five seconds of a look already under way', async () => {
  const { pc, waited, atOnce } = await hanging()
  pc.sync.freshen()
  await idle()
  pc.clock.at += 2_000
  expect(await atOnce('MSFT')).toBe(false)
  expect(pc.delays()).toContain(3_000)
  await waited(3_000)
  expect(pc.local.state?.symbol).toBe('MSFT')
})

test('Should not make a save wait for a look that has been under way five seconds', async () => {
  const { pc, atOnce } = await hanging()
  pc.sync.freshen()
  await idle()
  pc.clock.at += 5_000
  expect(await atOnce('MSFT')).toBe(true)
})

test('Should make a save wait again a minute after one waited in vain', async () => {
  const { google, pc, drive, waited, atOnce } = await hanging()
  google.box.down = 'offline'
  expect(await atOnce('MSFT')).toBe(false)
  await waited(5_000)
  drive.open()
  await idle()
  const later = held()
  pc.gate.wait = () => later.wait
  pc.clock.at += MINUTE
  expect(await atOnce('NVDA')).toBe(false)
})

test('Should not make saves wait for a minute after Drive was slow to fail in the background', async () => {
  const { google, pc, drive, atOnce } = await hanging()
  google.box.down = 'unavailable'
  pc.sync.freshen()
  await idle()
  pc.clock.at += 2_000
  drive.open()
  await idle()
  const retry = held()
  pc.gate.wait = () => retry.wait
  pc.clock.at += 30_000
  await pc.fire(30_000)
  expect(await atOnce('MSFT')).toBe(true)
})

test('Should make saves wait again after signing in again, however recently one waited in vain', async () => {
  const { pc, drive, waited, atOnce } = await hanging()
  expect(await atOnce('MSFT')).toBe(false)
  await waited(5_000)
  drive.open()
  await idle()
  await pc.sync.signOut()
  const next = held()
  let calls = 0
  pc.gate.wait = () => ((calls += 1) > 1 ? next.wait : Promise.resolve())
  await pc.signIn()
  expect(await atOnce('NVDA')).toBe(false)
})

test('Should not hold a failure of this computer against Drive, however long it took', async () => {
  const { pc, drive, atOnce } = await hanging()
  pc.account.refuses = true
  pc.sync.freshen()
  await idle()
  pc.clock.at += 2_000
  drive.open()
  await idle()
  const retry = held()
  pc.gate.wait = () => retry.wait
  pc.clock.at += 30_000
  await pc.fire(30_000)
  expect(await atOnce('MSFT')).toBe(false)
})

test('Should not hold against a new sign-in a wait begun before it', async () => {
  const { pc, drive, waited, atOnce } = await hanging()
  expect(await atOnce('MSFT')).toBe(false)
  pc.gate.wait = () => Promise.resolve()
  await pc.sync.signOut()
  await pc.signIn()
  const next = held()
  pc.gate.wait = () => next.wait
  await waited(5_000)
  drive.open()
  await idle()
  expect(await atOnce('NVDA')).toBe(false)
})

// A computer over a real settings file, so that its revisions are the ones its pages are given.
const onDisk = async (google: Google) => {
  const dir = await mkdtemp(join(tmpdir(), 'doji-sync-'))
  const file = join(dir, 'state.json')
  const clock = { at: NOW }
  const record = { saved: null as unknown, refuses: false }
  const synced = { saved: null as unknown }
  // Runs before each request to Drive answers.
  const gate = { wait: async () => undefined as void }
  // Starting doji again keeps nothing but the three files.
  const start = () => {
    const store = createStateStore(createNodeFiles(dir), () => new Date(clock.at))
    const { auth } = fakeAuth(google, clock)
    const sync = createGoogleSync({
      client: CLIENT,
      auth,
      makeDrive: (token) => google.drive(token, () => gate.wait()),
      local: store,
      store: {
        load: async () => record.saved,
        save: async (data) => {
          if (record.refuses) throw new Error('disk full')
          record.saved = JSON.parse(JSON.stringify(data))
        },
        clear: async () => {
          record.saved = null
        },
      },
      base: {
        load: async () => synced.saved,
        save: async (data) => {
          synced.saved = JSON.parse(JSON.stringify(data))
        },
        clear: async () => {
          synced.saved = null
        },
      },
      version: '0.1.0',
      onReplaced: () => undefined,
      now: () => clock.at,
      setTimer: () => null,
      clearTimer: () => undefined,
    })
    const saves = trackSaves(store, { beforeSave: () => sync.beforeSave(), saved: () => sync.localChanged() })
    return { store, sync, saves }
  }
  const first = start()
  await first.sync.signIn()
  await first.sync.finishSignIn(new URLSearchParams({ code: 'c1', state: 's1' }))
  await first.sync.syncNow()
  return { file, clock, record, synced, gate, restart: start, ...first }
}

test.each([
  ['', false],
  [' and the sync record could not be written then', true],
])('Should ask, not upload, after lost settings were saved over offline, though doji restarted since%s', async (_name, refuses) => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO')), NOW - MINUTE)
  const pc = await onDisk(google)
  google.box.down = 'offline'
  await rm(pc.file)
  pc.clock.at += 2 * MINUTE
  pc.record.refuses = refuses
  expect(await pc.saves.save(stateWith('MSFT'), 1)).toMatchObject({ ok: true })
  pc.record.refuses = false
  google.box.down = null
  const again = pc.restart()
  await again.sync.syncNow()
  expect(await again.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
  expect(google.stored()).toBe(driveTextOf(stateWith('KO')))
})

const withoutLineage = (value: unknown): unknown => JSON.parse(JSON.stringify({ ...(value as object), lineage: undefined }))

test('Should carry on from the record and the file left before lineages, and ask once that file is lost', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO')), NOW - MINUTE)
  const pc = await onDisk(google)
  pc.record.saved = withoutLineage(pc.record.saved)
  await writeFile(pc.file, JSON.stringify(withoutLineage(JSON.parse(await readFile(pc.file, 'utf8')))))
  const again = pc.restart()
  const shown = await again.saves.read()
  expect(await again.saves.save({ ...shown, symbol: 'MSFT' }, shown.rev)).toMatchObject({ ok: true })
  await again.sync.syncNow()
  expect(await again.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
  expect(pc.record.saved).toMatchObject({ lineage: '' })
  google.box.down = 'offline'
  await rm(pc.file)
  pc.clock.at += 2 * MINUTE
  expect(await again.saves.save(stateWith('NVDA'), 1)).toMatchObject({ ok: true })
  google.box.down = null
  await again.sync.syncNow()
  expect(await again.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
})

test('Should upload what is saved after a restart over the settings it last synced, without the lineage', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO')), NOW - MINUTE)
  const again = (await onDisk(google)).restart()
  const shown = await again.saves.read()
  expect(await again.saves.save({ ...shown, symbol: 'MSFT' }, shown.rev)).toMatchObject({ ok: true })
  await again.sync.syncNow()
  expect(await again.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
  expect(google.stored()).not.toContain('lineage')
})

test.each([
  ['deleted', (file: string) => rm(file)],
  ['broken', (file: string) => writeFile(file, '{ oops')],
  ['emptied', (file: string) => writeFile(file, '{}')],
  ['cut down to their version', (file: string) => writeFile(file, '{"version":1}')],
  ['watchlist-less', (file: string) => writeFile(file, '{"version":1,"watchlists":[]}')],
])('Should refuse the save of an open page over %s settings and keep the newer copy of Drive', async (_name, lose) => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO')), NOW - MINUTE)
  const pc = await onDisk(google)
  const newer = driveTextOf(stateWith('KO', { notes: { KO: 'from the other computer' } }))
  // Once for a computer just set up, and again for a page showing what was brought back the first time.
  for (let loss = 1; loss <= 2; loss += 1) {
    const shown = await pc.saves.read()
    google.put(newer, pc.clock.at + 1_000)
    await lose(pc.file)
    pc.clock.at += 2_000
    expect(await pc.saves.save({ ...shown, symbol: 'MSFT' }, shown.rev)).toEqual({ ok: false, reason: 'conflict' })
    expect(google.stored()).toBe(newer)
    expect(await pc.saves.read()).toMatchObject({ symbol: 'KO', notes: { KO: 'from the other computer' } })
  }
})

test('Should bring the copy of Drive back over a file left without watchlists, and upload nothing', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO')), NOW - MINUTE)
  const pc = await onDisk(google)
  await writeFile(pc.file, '{"version":1,"watchlists":[]}')
  await pc.sync.syncNow()
  expect(google.uploads).toEqual([])
  expect(await pc.store.read()).toMatchObject({ symbol: 'KO' })
})

test('Should stop looking when stopped', async () => {
  const { pc } = await synced()
  await pc.sync.start()
  pc.edit('MSFT')
  pc.sync.stop()
  expect(pc.delays()).toEqual([])
})

// Two computers in step: one that had settings, and a second one that took them from Drive.
const pair = async () => {
  const { google, pc } = await synced()
  const other = computer(google)
  await other.signIn()
  google.uploads.splice(0)
  return { google, pc, other }
}

type Computer = ReturnType<typeof computer>

// A change made, and sent up, a minute or so later on a computer.
const sends = async (pc: Computer, change: Partial<AppState> | string, at: number) => {
  pc.clock.at = at
  pc.edit(change)
  await pc.fire(3_000)
}

const noted = (text: string): Partial<AppState> => ({ notes: { KO: text } })

const inDrive = (google: Google): AppState => JSON.parse(google.stored() as string) as AppState

// As many changes, each sent up, a tenth of a second apart.
const uploadsFrom = async (pc: Computer, count: number, from: number) => {
  for (let turn = 0; turn < count; turn += 1) await sends(pc, turn % 2 ? 'AAPL' : 'TSLA', from + turn * 100)
}

// The files of a computer taken up by another run of doji: after a restart, or in a data folder copied elsewhere.
const restarted = (google: Google, old: Computer): Computer => {
  const next = computer(google, old.local.state, old.account.saved)
  Object.assign(next.local, old.local, { refusals: 0 })
  next.base.saved = old.base.saved
  next.clock.at = old.clock.at
  return next
}

test('Should upload nothing from a new computer whose Drive is empty', async () => {
  const google = fakeGoogle()
  const pc = computer(google)
  await pc.signIn()
  await pc.sync.syncNow()
  expect(google.uploads).toEqual([])
  expect(google.files).toEqual([])
  expect(pc.account.saved).toMatchObject({ lineage: 'none' })
  expect(pc.account.saved).not.toHaveProperty('syncedAs')
  expect(pc.base.saved).toBeNull()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null, lastSyncAt: null })
})

test('Should keep the time of an earlier sync when there is nothing here or in Drive', async () => {
  const record = { email: 'ana@example.com', refreshToken: 'saved-refresh', lastSyncAt: '2026-11-26T10:00:00.000Z' }
  const pc = computer(fakeGoogle(), null, record)
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', lastSyncAt: record.lastSyncAt })
})

test('Should ask before a new computer changed offline replaces what another uploaded to the empty Drive', async () => {
  const google = fakeGoogle()
  const fresh = computer(google)
  await fresh.signIn()
  const other = computer(google, stateWith('NVDA'))
  await other.signIn()
  const theirs = google.raw()
  google.box.down = 'offline'
  fresh.clock.at = NOW + MINUTE
  expect(await fresh.change({ symbol: 'MSFT' })).toMatchObject({ ok: true })
  google.box.down = null
  await fresh.sync.syncNow()
  expect(await fresh.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.raw()).toBe(theirs)
  expect(fresh.local.state?.symbol).toBe('MSFT')
})

// A computer as doji left it when it uploaded the defaults of a new computer to an empty Drive.
test('Should ask too when an earlier doji had uploaded the defaults of the new computer', async () => {
  const google = fakeGoogle()
  const defaults = hashOf(driveTextOf(normalizeState(null)))
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  const record = { email: 'ana@example.com', refreshToken: 'saved-refresh', syncedHash: defaults, localHash: defaults, lineage: 'none' }
  const pc = computer(google, null, record)
  pc.edit('MSFT', NOW + 2 * MINUTE)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
  expect(google.stored()).toBe(driveTextOf(stateWith('NVDA')))
})

test('Should upload over the defaults an earlier doji uploaded while Drive still holds them', async () => {
  const google = fakeGoogle()
  const text = driveTextOf(normalizeState(null))
  google.put(text, NOW)
  const record = { email: 'ana@example.com', refreshToken: 'saved-refresh', syncedHash: hashOf(text), localHash: hashOf(text), lineage: 'none' }
  const pc = computer(google, null, record)
  pc.edit('MSFT', NOW + MINUTE)
  await pc.sync.syncNow()
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
})

test('Should merge from no copy kept here when there were no settings at the last sync', async () => {
  const { google, pc } = await synced()
  pc.account.saved = { ...(pc.account.saved as object), lineage: 'none' }
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  pc.edit('MSFT', NOW + 2 * MINUTE)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
})

test('Should upload nothing over an unreadable copy from a computer without settings', async () => {
  const google = fakeGoogle()
  google.put('not json', NOW)
  const pc = computer(google)
  await pc.signIn()
  expect(google.uploads).toEqual([])
  expect(google.stored()).toBe('not json')
  expect(pc.local.state).toBeNull()
})

test('Should keep both a change made offline and one made meanwhile on another computer', async () => {
  const { google, pc, other } = await pair()
  google.box.down = 'offline'
  await sends(pc, noted('from the first'), NOW + MINUTE)
  google.box.down = null
  await sends(other, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  pc.clock.at = NOW + 3 * MINUTE
  const status = await pc.sync.syncNow()
  const both = { notes: { KO: 'from the first' }, flags: { KO: 'red' } }
  expect(pc.local.state).toMatchObject(both)
  expect(JSON.parse(google.stored() as string)).toMatchObject(both)
  expect(status).toMatchObject({ sync: 'idle', replaced: 'merge', replacedRev: pc.local.state?.rev })
  expect(pc.replaced.at(-1)).toMatchObject(both)
  expect(pc.copies.at(-1)).toMatchObject(noted('from the first'))
  expect(pc.copies.at(-1)?.flags).toEqual({})
  expect(await other.sync.syncNow()).toMatchObject({ sync: 'idle', replaced: 'copy' })
  expect(other.local.state).toMatchObject(both)
  const uploads = google.uploads.length
  await pc.sync.syncNow()
  await other.sync.syncNow()
  expect(google.uploads).toHaveLength(uploads)
})

test.each([
  ['the change here', NOW + 3 * MINUTE, NOW + 2 * MINUTE, 'MSFT'],
  ['the change in Drive', NOW + 2 * MINUTE, NOW + 3 * MINUTE, 'NVDA'],
])('Should keep %s of a field both changed, when it is the later one', async (_name, here, there, symbol) => {
  const { google, pc, other } = await pair()
  google.box.down = 'offline'
  await sends(pc, { symbol: 'MSFT', theme: 'light' }, here)
  google.box.down = null
  await sends(other, { symbol: 'NVDA', timeframe: 'W' }, there)
  await pc.sync.syncNow()
  expect(pc.local.state).toMatchObject({ symbol, theme: 'light', timeframe: 'W' })
  await other.sync.syncNow()
  expect(other.local.state).toMatchObject({ symbol, theme: 'light', timeframe: 'W' })
})

// The first computer changed offline and the second one meanwhile: both sides wait to be merged on the first.
const diverged = async () => {
  const { google, pc, other } = await pair()
  google.box.down = 'offline'
  await sends(pc, noted('from the first'), NOW + MINUTE)
  google.box.down = null
  await sends(other, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  google.uploads.splice(0)
  return { google, pc, other }
}

const merged = { notes: { KO: 'from the first' }, flags: { KO: 'red' } }

test('Should reach the same on the next look when the upload of a merge fails', async () => {
  const { google, pc } = await diverged()
  let calls = 0
  // The file is found and downloaded, and the upload that follows fails.
  pc.gate.wait = async () => {
    if ((calls += 1) === 3) google.box.down = 'offline'
  }
  await pc.sync.syncNow()
  expect(pc.local.state).toMatchObject(merged)
  expect(google.uploads).toEqual([])
  expect(await pc.sync.status()).toMatchObject({ sync: 'offline', replaced: 'merge' })
  expect(pc.account.saved).toMatchObject({ syncedHash: hashOf(google.raw() as string), syncedAs: uploadIn(google) })
  google.box.down = null
  const replaced = pc.replaced.length
  await pc.sync.syncNow()
  expect(JSON.parse(google.stored() as string)).toMatchObject(merged)
  expect(pc.replaced).toHaveLength(replaced)
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
})

test('Should upload nothing when a save lands while the merge is being written, and merge it too', async () => {
  const { google, pc } = await diverged()
  let open: () => void = () => undefined
  pc.local.replacing = new Promise<void>((done) => (open = done))
  const syncing = pc.sync.syncNow()
  await idle()
  pc.edit({ theme: 'light' }, NOW + 3 * MINUTE)
  open()
  await syncing
  expect(google.uploads).toEqual([])
  expect(pc.local.state).toMatchObject({ ...noted('from the first'), theme: 'light' })
  expect(pc.local.state?.flags).toEqual({})
  pc.local.replacing = undefined
  await pc.fire(3_000)
  expect(pc.local.state).toMatchObject({ ...merged, theme: 'light' })
  expect(JSON.parse(google.stored() as string)).toMatchObject({ ...merged, theme: 'light' })
})

test('Should upload nothing when signed out while the merge was being written', async () => {
  const { google, pc } = await diverged()
  let open: () => void = () => undefined
  pc.local.replacing = new Promise<void>((done) => (open = done))
  const syncing = pc.sync.syncNow()
  await idle()
  const leaving = pc.sync.signOut()
  open()
  await Promise.all([syncing, leaving])
  expect(google.uploads).toEqual([])
  expect(pc.base.saved).toBeNull()
})

test('Should ask when both sides changed and no copy here tells what they come from', async () => {
  const { google, pc } = await diverged()
  pc.base.saved = null
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
  expect(pc.local.state).toMatchObject(noted('from the first'))
  expect(pc.local.state?.flags).toEqual({})
})

test('Should ask later, no more, when the copy to merge from could not be kept', async () => {
  const google = fakeGoogle()
  const pc = computer(google, stateWith('KO'))
  pc.base.refuses = true
  await pc.signIn()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
  await sends(pc, 'MSFT', NOW + MINUTE)
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
  google.put(driveTextOf(stateWith('NVDA')), NOW + 2 * MINUTE)
  pc.edit('TSLA', NOW + 3 * MINUTE)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
})

test('Should merge after upgrading once a look found this computer and Drive alike', async () => {
  const { google, pc } = fromBeforeLineages()
  await pc.sync.syncNow()
  pc.edit(noted('here'), NOW + 2 * MINUTE)
  google.put(driveTextOf(stateWith('KO', { flags: { KO: 'red' } })), NOW + MINUTE)
  await pc.sync.syncNow()
  expect(pc.local.state).toMatchObject({ notes: { KO: 'here' }, flags: { KO: 'red' } })
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
})

test.each([0, 1, 2, 150])('Should give back what a computer changed when another uploads without having seen it, and %i times more', async (more) => {
  const { google, pc, other } = await pair()
  const drive = held()
  let calls = 0
  // The second computer has found the file, and its upload waits.
  other.gate.wait = () => ((calls += 1) === 2 ? drive.wait : Promise.resolve())
  other.clock.at = NOW + 2 * MINUTE
  other.edit({ flags: { KO: 'red' } })
  await other.fire(3_000)
  await sends(pc, noted('from the first'), NOW + MINUTE)
  drive.open()
  await idle()
  expect(inDrive(google)).toMatchObject({ flags: { KO: 'red' } })
  expect(inDrive(google).notes).toEqual({})
  const shown = Array.from({ length: more }, (_, turn) => (turn % 2 ? 'NVDA' : 'MSFT'))
  for (const [turn, symbol] of shown.entries()) await sends(other, symbol, NOW + 3 * MINUTE + turn * 100)
  const both = { ...merged, symbol: shown.at(-1) ?? 'KO' }
  pc.clock.at = NOW + 10 * MINUTE
  await pc.sync.syncNow()
  expect(pc.local.state).toMatchObject(both)
  expect(JSON.parse(google.stored() as string)).toMatchObject(both)
  await other.sync.syncNow()
  expect(other.local.state).toMatchObject(both)
})

test('Should leave removed a note another computer saw and then removed, however much it uploads after', async () => {
  const { google, pc, other } = await pair()
  await sends(pc, noted('from the first'), NOW + MINUTE)
  await other.sync.syncNow()
  expect(other.local.state).toMatchObject(noted('from the first'))
  await sends(other, { notes: {} }, NOW + 2 * MINUTE)
  await sends(other, 'MSFT', NOW + 3 * MINUTE)
  await sends(other, 'NVDA', NOW + 4 * MINUTE)
  pc.clock.at = NOW + 5 * MINUTE
  await pc.sync.syncNow()
  expect([pc.local.state?.symbol, inDrive(google).symbol]).toEqual(['NVDA', 'NVDA'])
  expect([pc.local.state?.notes, inDrive(google).notes]).toEqual([{}, {}])
})

test('Should name in a copy at most 500 runs, those with the latest uploads, and the last step it left out', async () => {
  const { google, pc } = await synced()
  const { by } = stampIn(google)
  // Runs that do not tell where their upload comes, and then runs that do, the later in the list the later their upload.
  const unplaced = Array.from({ length: 5 }, (_, index) => `u${index} 1`)
  const older = Array.from({ length: 600 }, (_, index) => `r${index} 1 ${index + 2}`)
  const untold = Array.from({ length: 150 }, (_, index) => `h${index}`)
  const seen = [older[0], ...unplaced, `${by} 1 1`, ...older.slice(1)]
  const doji = { format: STATE_FORMAT, version: '0.1.0', holds: STATE_FORMAT, by: 'r0', seen, untold, cut: 7 }
  google.put(withField(driveTextOf(stateWith('NVDA')), { doji }), NOW + MINUTE)
  await pc.sync.syncNow()
  await sends(pc, 'MSFT', NOW + 2 * MINUTE)
  expect(stampIn(google).seen).toEqual([`${by} 2 602`, ...older.slice(101).reverse()])
  // The latest of those left out is r100, whose step is 102.
  expect(stampIn(google).cut).toBe(102)
  expect(stampIn(google).untold).toEqual(untold.slice(0, 100))
  // Once no copy kept here names the runs left out, only what the copies say of them is left.
  await sends(pc, 'AAPL', NOW + 3 * MINUTE)
  await sends(pc, 'TSLA', NOW + 4 * MINUTE)
  expect(stampIn(google).cut).toBe(102)
})

test.each([
  [499, 'idle'],
  [500, 'choose'],
])('Should give back what was uploaded over, however many uploads came after, up to the copies a copy names: %i more', async (more, sync) => {
  const { google, pc, other } = await pair()
  const through = await slowUpload(other, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  await sends(pc, noted('from the first'), NOW + MINUTE)
  await through()
  await uploadsFrom(other, more, NOW + 3 * MINUTE)
  expect(stampIn(google).builtOn).toHaveLength(Math.min(more + 1, 500))
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync })
}, 30_000)

test('Should name in a merge of what was written over the copy it brings back', async () => {
  const { google, pc, other } = await pair()
  const through = await slowUpload(other, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  await sends(pc, noted('from the first'), NOW + MINUTE)
  const mine = google.raw() as string
  await through()
  const theirs = google.raw() as string
  pc.clock.at = NOW + 3 * MINUTE
  await pc.sync.syncNow()
  expect(stampIn(google).builtOn.slice(0, 2)).toEqual([hashOf(theirs).slice(0, 12), hashOf(mine).slice(0, 12)])
})

// A copy that went over the one before the last of the first computer, naming neither the run of its last one nor
// anything of it: as when whoever wrote it had seen it, and then its run was left out for being among the oldest.
test.each([
  [3, 'choose'],
  [2, 'idle'],
])('Should not take a copy for unseen once its run may be among those left out, up to the step %i: %s', async (cut, sync) => {
  const { google, pc, other } = await pair()
  await sends(pc, 'MSFT', NOW + MINUTE)
  const first = google.raw() as string
  other.clock.at = NOW + 2 * MINUTE
  await other.sync.syncNow()
  await sends(other, noted('gone later'), NOW + 3 * MINUTE)
  pc.clock.at = NOW + 4 * MINUTE
  await pc.sync.syncNow()
  const { doji } = JSON.parse(first) as { doji: Stamp }
  const seen = ['later 1 100', ...doji.seen]
  const builtOn = [hashOf(first).slice(0, 12)]
  google.put(withField(first, { doji: { ...doji, by: 'later', seen, builtOn, cut } }), NOW + 5 * MINUTE)
  pc.clock.at = NOW + 6 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync })
  expect(inDrive(google).notes).toEqual(sync === 'choose' ? {} : { KO: 'gone later' })
})

test('Should give back what a computer merged into the very copy another uploads over', async () => {
  const { google, pc, other } = await pair()
  google.box.down = 'offline'
  await sends(pc, noted('from the first'), NOW + MINUTE)
  google.box.down = null
  await sends(other, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  const drive = held()
  let calls = 0
  // The second computer has found its own copy again, and its next upload waits.
  other.gate.wait = () => ((calls += 1) === 2 ? drive.wait : Promise.resolve())
  other.clock.at = NOW + 3 * MINUTE
  other.edit({ theme: 'light' })
  await other.fire(3_000)
  pc.clock.at = NOW + 4 * MINUTE
  await pc.sync.syncNow()
  expect(JSON.parse(google.stored() as string)).toMatchObject(merged)
  drive.open()
  await idle()
  expect(inDrive(google)).toMatchObject({ theme: 'light' })
  expect(inDrive(google).notes).toEqual({})
  await pc.sync.syncNow()
  const all = { ...merged, theme: 'light' }
  expect(pc.local.state).toMatchObject(all)
  expect(JSON.parse(google.stored() as string)).toMatchObject(all)
})

// The next upload of a computer waits, once it has found the file, until it is let through.
const slowUpload = async (pc: Computer, change: Partial<AppState> | string, at: number) => {
  const drive = held()
  let calls = 0
  pc.gate.wait = () => ((calls += 1) === 2 ? drive.wait : Promise.resolve())
  await sends(pc, change, at)
  return async () => {
    pc.gate.wait = async () => undefined
    drive.open()
    await idle()
  }
}

test.each([0, 150])('Should ask when another computer uploads without having seen either of the last two copies here, after %i earlier ones', async (earlier) => {
  const { google, pc, other } = await pair()
  await uploadsFrom(pc, earlier, NOW + 1000)
  other.clock.at = NOW + 30_000
  await other.sync.syncNow()
  const through = await slowUpload(other, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  await sends(pc, noted('from the first'), NOW + MINUTE)
  await sends(pc, 'MSFT', NOW + 3 * MINUTE)
  await through()
  const theirs = google.raw()
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'choose' })
  expect(pc.local.state).toMatchObject({ ...noted('from the first'), symbol: 'MSFT' })
  expect(google.raw()).toBe(theirs)
})

test('Should merge, without asking, what a computer changed while the other uploaded more than a hundred times', async () => {
  const { google, pc, other } = await pair()
  for (let turn = 0; turn < 105; turn += 1) await sends(pc, turn % 2 ? 'NVDA' : 'MSFT', NOW + (1 + turn) * MINUTE)
  other.edit({ theme: 'light' }, NOW + 200 * MINUTE)
  other.clock.at = NOW + 200 * MINUTE
  expect(await other.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  const both = { symbol: 'MSFT', theme: 'light' }
  expect(other.local.state).toMatchObject(both)
  expect(inDrive(google)).toMatchObject(both)
})

test('Should ask when two computers have written over each other twice without seeing it', async () => {
  const { google, pc, other } = await pair()
  const first = await slowUpload(other, { flags: { KO: 'red' } }, NOW + MINUTE)
  await sends(pc, noted('from the first'), NOW + 2 * MINUTE)
  const second = await slowUpload(pc, 'MSFT', NOW + 3 * MINUTE)
  await first()
  const third = await slowUpload(other, { theme: 'light' }, NOW + 4 * MINUTE)
  await second()
  expect(inDrive(google).symbol).toBe('MSFT')
  await third()
  expect(inDrive(google)).toMatchObject({ theme: 'light', symbol: 'KO' })
  const theirs = google.raw()
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'choose' })
  expect(pc.local.state).toMatchObject({ ...noted('from the first'), symbol: 'MSFT' })
  expect(google.raw()).toBe(theirs)
})

// Three computers in turn: two stop at different copies while the first one goes on uploading, and the one that stopped
// earlier comes back first.
const twoAway = async (uploads: number, meanwhile: (other: Computer) => void) => {
  const { google, pc, other } = await pair()
  const third = computer(google)
  await third.signIn()
  await uploadsFrom(pc, 3, NOW + 1000)
  third.clock.at = NOW + MINUTE
  await third.sync.syncNow()
  await uploadsFrom(pc, 4, NOW + 2 * MINUTE)
  other.clock.at = NOW + 3 * MINUTE
  await other.sync.syncNow()
  meanwhile(other)
  await uploadsFrom(pc, uploads, NOW + 4 * MINUTE)
  third.clock.at = NOW + 20 * MINUTE
  expect(await third.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  await sends(third, noted('from the third'), NOW + 21 * MINUTE)
  other.clock.at = NOW + 22 * MINUTE
  return { google, pc, other }
}

test.each([
  [105, false],
  [105, true],
  [300, false],
  [300, true],
])('Should ask nothing of a computer back after %i uploads, when one away longer uploaded first (changed offline: %s)', async (uploads, changed) => {
  const { google, other } = await twoAway(uploads, (pc) => {
    if (changed) pc.edit({ flags: { TSLA: 'green' } }, NOW + 3 * MINUTE + 1000)
  })
  expect(await other.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  const all = { ...noted('from the third'), flags: changed ? { TSLA: 'green' } : {} }
  expect(other.local.state).toMatchObject(all)
  expect(inDrive(google)).toMatchObject(all)
})

test('Should leave removed a note a computer had when it left, whoever uploads before it is back', async () => {
  const { google, pc, other } = await pair()
  const third = computer(google)
  await third.signIn()
  await uploadsFrom(pc, 5, NOW)
  await sends(pc, noted('gone later'), NOW + MINUTE)
  other.clock.at = NOW + 2 * MINUTE
  await other.sync.syncNow()
  await sends(pc, { notes: {} }, NOW + 3 * MINUTE)
  await uploadsFrom(pc, 120, NOW + 4 * MINUTE)
  await sends(third, { theme: 'light' }, NOW + 20 * MINUTE)
  other.clock.at = NOW + 30 * MINUTE
  await other.sync.syncNow()
  expect([other.local.state?.notes, inDrive(google).notes]).toEqual([{}, {}])
})

test.each([
  [499, 'idle'],
  [501, 'choose'],
])('Should know what a computer saw through %i later runs of doji, or ask: %s', async (runs, sync) => {
  const { google, pc, other } = await pair()
  let last = pc
  for (let turn = 0; turn < runs; turn += 1) {
    last = restarted(google, last)
    await sends(last, turn % 2 ? 'NVDA' : 'MSFT', NOW + (turn + 1) * 100)
  }
  other.clock.at = NOW + 10 * MINUTE
  expect(await other.sync.syncNow()).toMatchObject({ sync })
})

// The first computer is never started again, and uploads half way through the many restarts of the second one, so that
// the copies keep naming it. The third computer was last in step with a note that the second one removed before them.
test.each([
  [400, 'idle'],
  [501, 'choose'],
])('Should never bring back a removed note on a computer back after %i runs of another: %s', async (runs, sync) => {
  const { google, pc, other } = await pair()
  const third = computer(google)
  await third.signIn()
  await sends(pc, 'MSFT', NOW + 1000)
  other.clock.at = third.clock.at = NOW + 2000
  await other.sync.syncNow()
  await third.sync.syncNow()
  await sends(other, noted('gone later'), NOW + 3000)
  third.clock.at = NOW + 4000
  await third.sync.syncNow()
  await sends(other, { notes: {} }, NOW + 5000)
  let last = other
  for (let turn = 0; turn < runs; turn += 1) {
    const at = NOW + MINUTE + turn * 100
    if (turn === 250) {
      pc.clock.at = at
      await pc.sync.syncNow()
      await sends(pc, 'AMD', at)
    }
    last = restarted(google, last)
    await sends(last, turn % 2 ? 'NVDA' : 'MSFT', at + 50)
  }
  pc.clock.at = NOW + 10 * MINUTE
  await pc.sync.syncNow()
  await sends(pc, { theme: 'light' }, NOW + 11 * MINUTE)
  expect(inDrive(google)).toMatchObject({ theme: 'light', notes: {} })
  const theirs = google.raw()
  third.clock.at = NOW + 12 * MINUTE
  expect(await third.sync.syncNow()).toMatchObject({ sync })
  expect(inDrive(google).notes).toEqual({})
  if (sync === 'choose') {
    expect(google.raw()).toBe(theirs)
    expect(third.local.state).toMatchObject(noted('gone later'))
  } else expect(third.local.state?.notes).toEqual({})
}, 30_000)

test('Should give back, without asking, what was uploaded over after more than 500 runs of doji', async () => {
  const { google, pc } = await pair()
  let last = pc
  for (let turn = 0; turn < 501; turn += 1) {
    last = restarted(google, last)
    await sends(last, turn % 2 ? 'NVDA' : 'MSFT', NOW + (turn + 1) * 100)
  }
  const other = computer(google)
  other.clock.at = NOW + 2 * MINUTE
  await other.signIn()
  const through = await slowUpload(other, { flags: { KO: 'red' } }, NOW + 4 * MINUTE)
  await sends(last, noted('from the first'), NOW + 3 * MINUTE)
  await through()
  expect(inDrive(google).notes).toEqual({})
  last.clock.at = NOW + 10 * MINUTE
  expect(await last.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(last.local.state).toMatchObject(merged)
  expect(inDrive(google)).toMatchObject(merged)
}, 30_000)

test('Should not take the uploads of a doji started again for those it made before', async () => {
  const { google, pc, other } = await pair()
  await uploadsFrom(pc, 2, NOW + 1000)
  other.clock.at = NOW + 30_000
  await other.sync.syncNow()
  const again = restarted(google, pc)
  const through = await slowUpload(other, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  await sends(again, noted('from the first'), NOW + MINUTE)
  await through()
  again.clock.at = NOW + 10 * MINUTE
  expect(await again.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(again.local.state).toMatchObject(merged)
  expect(inDrive(google)).toMatchObject(merged)
})

test.each([
  [1, 'idle'],
  [2, 'choose'],
])('Should tell apart a computer given a copy of the data folder of this one, over %i uploads it did not see: %s', async (count, sync) => {
  const { google, pc } = await pair()
  await sends(pc, 'AAPL', NOW + 1000)
  const twin = restarted(google, pc)
  const through = await slowUpload(twin, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  await sends(pc, noted('from the first'), NOW + MINUTE)
  if (count === 2) await sends(pc, 'MSFT', NOW + 3 * MINUTE)
  await through()
  const theirs = inDrive(google)
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync })
  expect(pc.local.state).toMatchObject(count === 1 ? merged : noted('from the first'))
  expect(inDrive(google)).toMatchObject(count === 1 ? merged : theirs)
})

test('Should name its uploads anew after one that fails', async () => {
  const { google, pc } = await synced()
  const { by } = stampIn(google)
  let calls = 0
  // The file is found, and the upload that follows fails.
  pc.gate.wait = async () => {
    if ((calls += 1) === 2) google.box.down = 'offline'
  }
  await sends(pc, 'MSFT', NOW + MINUTE)
  pc.gate.wait = async () => undefined
  google.box.down = null
  await pc.sync.syncNow()
  const after = stampIn(google)
  expect(after.by).not.toBe(by)
  // The upload after the failed one still comes after it among all uploads.
  expect(after.seen).toEqual([`${after.by} 1 3`, `${by} 1 1`])
})

// An upload the computer gives up before Drive applies it. What is returned has Drive apply it then.
const givenUp = async (google: Google, pc: Computer, change: Partial<AppState>, at: number) => {
  const { drive } = google
  let sent = ''
  google.drive = (...args) => ({
    ...drive(...args),
    update: async (_id, text) => {
      sent = text
      throw googleError('offline')
    },
  })
  await sends(pc, change, at)
  google.drive = drive
  return (landing: number) => google.put(sent, landing)
}

test('Should keep what was uploaded since an upload given up that reaches Drive late', async () => {
  const { google, pc, other } = await pair()
  const land = await givenUp(google, pc, noted('from the first'), NOW + MINUTE)
  await sends(pc, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  other.clock.at = NOW + 3 * MINUTE
  await other.sync.syncNow()
  land(NOW + 4 * MINUTE)
  for (const computer of [other, pc, other]) {
    computer.clock.at = NOW + 10 * MINUTE
    expect(await computer.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  }
  expect([pc.local.state, other.local.state, inDrive(google)]).toEqual(Array(3).fill(expect.objectContaining(merged)))
})

test('Should ask when an upload given up reaches Drive after two later ones', async () => {
  const { google, pc } = await pair()
  const land = await givenUp(google, pc, noted('from the first'), NOW + MINUTE)
  await sends(pc, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  await sends(pc, { theme: 'light' }, NOW + 3 * MINUTE)
  land(NOW + 4 * MINUTE)
  const theirs = google.raw()
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'choose' })
  expect(pc.local.state).toMatchObject({ ...merged, theme: 'light' })
  expect(google.raw()).toBe(theirs)
})

test('Should upload over the copy last synced without asking, though no copy of it is kept here', async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('MSFT')), NOW + MINUTE)
  await pc.sync.syncNow()
  pc.base.saved = null
  pc.edit('NVDA', NOW + 2 * MINUTE)
  pc.clock.at = NOW + 2 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(inDrive(google).symbol).toBe('NVDA')
})

test('Should merge, from the last copy synced here, what an earlier doji wrote over it', async () => {
  const { google, pc } = await synced()
  await sends(pc, noted('seen by both'), NOW + MINUTE)
  pc.edit({ theme: 'light' }, NOW + 2 * MINUTE)
  google.put(driveTextOf(stateWith('KO', { flags: { KO: 'red' } })), NOW + 3 * MINUTE)
  pc.clock.at = NOW + 4 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(pc.local.state?.notes).toEqual({})
  expect(pc.local.state).toMatchObject({ flags: { KO: 'red' }, theme: 'light' })
})

const withField = (text: string, field: object): string => JSON.stringify({ ...(JSON.parse(text) as object), ...field }, null, 2)

test('Should merge without asking a copy of an earlier doji that still holds the market ticker', async () => {
  const { google, pc } = await synced()
  pc.edit({ theme: 'light' }, NOW + MINUTE)
  const items = Array.from({ length: 13 }, (_, index) => ({ symbol: `S${index}`, name: 'S' }))
  google.put(
    withField(driveTextOf(stateWith('KO', { flags: { KO: 'red' } })), { ticker: { visible: true, items }, doji: { format: 2, version: '0.3.0', holds: 2 } }),
    NOW + 2 * MINUTE,
  )
  pc.clock.at = NOW + 3 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(pc.local.state).toMatchObject({ flags: { KO: 'red' }, theme: 'light' })
  expect(pc.local.state).toHaveProperty('ticker', { visible: true, items })
})

// Always the same numbers between 0 and 1 for a seed.
const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647

// Computers used one at a time, so that no two upload at once: doji is started again on some, others stay away for more
// than a hundred uploads, and one may still run the earlier doji. Each makes a few changes, or very many.
const usedInTurn = async (seed: number, count: number, withEarlier: boolean) => {
  const random = seeded(seed)
  const below = (limit: number) => Math.floor(random() * limit)
  const google = fakeGoogle()
  const notes = new Set<string>()
  let at = NOW
  let serial = 0
  const pcs = [computer(google, stateWith('KO'))]
  await pcs[0].signIn()
  while (pcs.length < count) {
    const pc = computer(google)
    await pc.signIn()
    pcs.push(pc)
  }
  const look = async (pc: Computer) => {
    pc.clock.at = at += 1000
    expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle' })
  }
  const change = (pc: Computer) => {
    const mine = pc.local.state?.notes ?? {}
    const names = Object.keys(mine)
    const roll = random()
    pc.clock.at = at += 1000
    if (roll < 0.25 || names.length === 0) {
      const name = `N${(serial += 1)}`
      notes.add(name)
      pc.edit({ notes: { ...mine, [name]: 'x' } })
    } else if (roll < 0.4) {
      const name = names[below(names.length)]
      notes.delete(name)
      pc.edit({ notes: Object.fromEntries(Object.entries(mine).filter(([other]) => other !== name)) })
    } else pc.edit(`S${(serial += 1)}`)
  }
  // The earlier doji takes Drive's copy before it adds to it.
  const changeAsEarlier = () => {
    let state = normalizeState(JSON.parse(google.raw() as string))
    for (let left = 1 + below(3); left > 0; left -= 1) {
      const name = `M${(serial += 1)}`
      notes.add(name)
      state = { ...state, notes: { ...state.notes, [name]: 'x' } }
      google.put(driveTextOf(state), (at += 1000))
    }
  }
  for (let turn = 0; turn < 14; turn += 1) {
    if (withEarlier && random() > 0.7) {
      changeAsEarlier()
      continue
    }
    const index = below(pcs.length)
    if (random() < 0.25) pcs[index] = restarted(google, pcs[index])
    // A change made before this computer looks at Drive again.
    if (withEarlier && random() < 0.3) change(pcs[index])
    await look(pcs[index])
    for (let left = random() < 0.25 ? 90 + below(60) : 1 + below(4); left > 0; left -= 1) {
      change(pcs[index])
      await look(pcs[index])
    }
    if (random() < 0.2) await look(pcs[below(pcs.length)])
  }
  for (const pc of [...pcs, ...pcs]) await look(pc)
  return { expected: [...notes].sort(), held: pcs.map((pc) => Object.keys(pc.local.state?.notes ?? {}).sort()) }
}

test.each([
  ['three computers', 3, false, [32676, 48514, 278165]],
  ['two computers and one on the earlier doji', 2, true, [72271, 88109, 222732]],
] as const)('Should ask nothing and keep every note and removal over a long use in turn: %s', async (_name, count, withEarlier, seeds) => {
  for (const seed of seeds) {
    const { expected, held } = await usedInTurn(seed, count, withEarlier)
    for (const notes of held) expect(notes, `seed ${seed}`).toEqual(expected)
  }
}, 30_000)

test.each<[string, () => Promise<{ google: Google; pc: Computer }>]>([
  [
    'taking it',
    async () => {
      const { google, pc, other } = await pair()
      await sends(other, 'MSFT', NOW + MINUTE)
      await pc.sync.syncNow()
      return { google, pc }
    },
  ],
  [
    'taking it on a computer without settings',
    async () => {
      const { google } = await pair()
      const pc = computer(google)
      await pc.signIn()
      return { google, pc }
    },
  ],
  [
    'a merge that adds nothing to it',
    async () => {
      const { google, pc, other } = await pair()
      google.box.down = 'offline'
      await sends(pc, { theme: 'light' }, NOW + MINUTE)
      google.box.down = null
      await sends(other, { theme: 'light', symbol: 'MSFT' }, NOW + 2 * MINUTE)
      await pc.sync.syncNow()
      return { google, pc }
    },
  ],
  [
    'finding at sign-in that it holds these settings',
    async () => {
      const { google } = await pair()
      const pc = computer(google, stateWith('KO'))
      await pc.signIn()
      return { google, pc }
    },
  ],
])('Should record which upload it is in step with after %s', async (_name, inStep) => {
  const { google, pc } = await inStep()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(pc.account.saved).toMatchObject({ syncedHash: hashOf(google.raw() as string), syncedAs: uploadIn(google) })
})

test('Should keep a version put back in Drive on a computer that saw the later ones, with what was changed over it', async () => {
  const { google, pc, other } = await pair()
  const third = computer(google)
  await third.signIn()
  await sends(third, 'NVDA', NOW + MINUTE)
  pc.clock.at = NOW + 2 * MINUTE
  await pc.sync.syncNow()
  await sends(pc, noted('second'), NOW + 3 * MINUTE)
  const second = google.raw() as string
  third.clock.at = NOW + 4 * MINUTE
  await third.sync.syncNow()
  await sends(third, { flags: { KO: 'red' } }, NOW + 5 * MINUTE)
  pc.clock.at = other.clock.at = NOW + 6 * MINUTE
  await pc.sync.syncNow()
  await other.sync.syncNow()
  google.put(second, NOW + 7 * MINUTE)
  pc.clock.at = NOW + 8 * MINUTE
  await pc.sync.syncNow()
  await sends(pc, { theme: 'light' }, NOW + 9 * MINUTE)
  other.clock.at = NOW + 10 * MINUTE
  expect(await other.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect([other.local.state?.flags, inDrive(google).flags]).toEqual([{}, {}])
  expect(other.local.state).toMatchObject({ ...noted('second'), theme: 'light' })
})

test('Should hand on from one upload to the next the copies of the earlier doji it was made over', async () => {
  const { google, pc, other } = await pair()
  const third = computer(google)
  await third.signIn()
  // Neither of the others sees what the first computer uploads before the earlier doji writes over it.
  await sends(pc, noted('from the first'), NOW + MINUTE)
  await sends(pc, 'AAPL', NOW + 2 * MINUTE)
  google.put(driveTextOf(stateWith('AAPL', noted('from the first'))), NOW + 3 * MINUTE)
  await sends(other, { theme: 'light' }, NOW + 4 * MINUTE)
  await sends(third, { timeframe: 'W' }, NOW + 5 * MINUTE)
  pc.clock.at = NOW + 6 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(pc.local.state).toMatchObject({ ...noted('from the first'), symbol: 'AAPL', theme: 'light', timeframe: 'W' })
})

const copyOf = (symbol: string): string => driveTextOf(stateWith(symbol))

// Two computers upgraded while in step with Drive.
const upgradedPair = async () => {
  const google = fakeGoogle()
  google.put(copyOf('KO'), NOW - 5 * MINUTE)
  const pc = computer(google, stateWith('KO'), recordOf('KO'))
  const other = computer(google, stateWith('KO'), recordOf('KO'))
  await pc.sync.syncNow()
  await other.sync.syncNow()
  return { google, pc, other }
}

describe.each([
  ['two computers set up with this doji', pair],
  ['two upgraded computers', upgradedPair],
])('With no copy kept here, between %s', (_name, fleet) => {
  test.each([
    ['take what another uploaded after seeing the last upload from here', false, false, 'idle'],
    ['ask when the other had not seen the last upload from here', true, false, 'choose'],
    ['ask when this computer changed too', false, true, 'choose'],
  ])('Should %s', async (_what, raced, changed, sync) => {
    const { google, pc, other } = await fleet()
    if (raced) {
      const through = await slowUpload(other, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
      await sends(pc, noted('from the first'), NOW + MINUTE)
      await through()
    } else {
      await sends(pc, noted('from the first'), NOW + MINUTE)
      other.clock.at = NOW + 90_000
      await other.sync.syncNow()
      await sends(other, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
    }
    const theirs = google.raw()
    pc.base.saved = null
    if (changed) pc.edit({ theme: 'light' }, NOW + 3 * MINUTE)
    pc.clock.at = NOW + 20 * MINUTE
    expect(await pc.sync.syncNow()).toMatchObject({ sync })
    expect(pc.local.state).toMatchObject(sync === 'idle' ? merged : noted('from the first'))
    expect(google.raw()).toBe(theirs)
  })
})

test('Should read again when Drive changes while its copy is being read', async () => {
  const { google, pc } = await synced()
  google.put(copyOf('MSFT'), NOW + MINUTE)
  let calls = 0
  // Another computer uploads between the look at the file and the read of it.
  pc.gate.wait = async () => {
    if ((calls += 1) === 2) google.put(copyOf('NVDA'), NOW + 2 * MINUTE)
  }
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(pc.replaced.map((state) => state.symbol)).toEqual(['NVDA'])
  const read = { hash: hashOf(copyOf('NVDA')), text: copyOf('NVDA') }
  expect(pc.base.saved).toMatchObject({ current: read })
  expect(pc.account.saved).toMatchObject({ syncedHash: read.hash })
})

test('Should give up, writing nothing, when Drive changes at every read of its copy', async () => {
  const { google, pc } = await synced()
  google.put(copyOf('MSFT'), NOW + MINUTE)
  const before = { base: pc.base.saved, record: pc.account.saved }
  const symbols = ['NVDA', 'TSLA', 'AMD']
  let calls = 0
  // Each try looks at the file, reads it and looks at it again.
  pc.gate.wait = async () => {
    if ((calls += 1) % 3 === 2) google.put(copyOf(symbols.shift() as string), NOW + 2 * MINUTE)
  }
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'failed', choice: null })
  expect(symbols).toEqual([])
  expect(google.uploads).toEqual([])
  expect(pc.local.state?.symbol).toBe('KO')
  expect({ base: pc.base.saved, record: pc.account.saved }).toEqual(before)
})

// The second computer has the third copy of Drive when the second one is put back there.
const restored = async () => {
  const google = fakeGoogle()
  const pc = computer(google, stateWith('KO', { flags: { KO: 'red', PEP: 'blue' } }))
  await pc.signIn()
  const other = computer(google)
  await other.signIn()
  await sends(pc, noted('second'), NOW + MINUTE)
  const second = google.raw() as string
  await sends(pc, { flags: { PEP: 'blue' } }, NOW + 2 * MINUTE)
  other.clock.at = NOW + 3 * MINUTE
  await other.sync.syncNow()
  google.put(second, NOW + 4 * MINUTE)
  pc.clock.at = other.clock.at = NOW + 5 * MINUTE
  return { google, pc, other }
}

test.each([
  [0, false],
  [1, false],
  [2, false],
  [0, true],
  [1, true],
])('Should keep a version put back in Drive, after %i changes on the first computer to see it (one waiting on the other: %s)', async (edits, waiting) => {
  const { google, pc, other } = await restored()
  if (waiting) other.edit({ theme: 'light' })
  await pc.sync.syncNow()
  const shown = ['MSFT', 'NVDA'].slice(0, edits)
  for (const [turn, symbol] of shown.entries()) await sends(pc, symbol, NOW + (6 + turn) * MINUTE)
  other.clock.at = NOW + 20 * MINUTE
  await other.sync.syncNow()
  await pc.sync.syncNow()
  const back = {
    ...noted('second'),
    flags: { KO: 'red', PEP: 'blue' },
    symbol: shown.at(-1) ?? 'KO',
    theme: waiting ? 'light' : DEFAULT_STATE.theme,
  }
  expect(inDrive(google)).toMatchObject(back)
  expect(pc.local.state).toMatchObject(back)
  expect(other.local.state).toMatchObject(back)
  expect([await pc.sync.status(), await other.sync.status()].map((status) => status.sync)).toEqual(['idle', 'idle'])
})

test('Should leave removed what was merged here and then removed there, though the upload of the merge failed', async () => {
  const { google, pc, other } = await pair()
  google.box.down = 'offline'
  await sends(pc, { flags: { KO: 'red' } }, NOW + MINUTE)
  google.box.down = null
  await sends(other, noted('from the second'), NOW + 2 * MINUTE)
  let calls = 0
  pc.gate.wait = async () => {
    if ((calls += 1) === 3) google.box.down = 'offline'
  }
  pc.clock.at = NOW + 3 * MINUTE
  await pc.sync.syncNow()
  expect(pc.local.state).toMatchObject(noted('from the second'))
  expect(inDrive(google).flags).toEqual({})
  pc.gate.wait = async () => undefined
  google.box.down = null
  await sends(other, { notes: {} }, NOW + 4 * MINUTE)
  pc.clock.at = NOW + 5 * MINUTE
  await pc.sync.syncNow()
  await other.sync.syncNow()
  for (const state of [pc.local.state as AppState, other.local.state as AppState, inDrive(google)]) {
    expect([state.notes, state.flags]).toEqual([{}, { KO: 'red' }])
  }
})

test('Should keep a version put back in Drive after a merge whose upload failed', async () => {
  const { google, pc, other } = await pair()
  const first = google.raw() as string
  google.box.down = 'offline'
  await sends(pc, noted('from the first'), NOW + MINUTE)
  google.box.down = null
  await sends(other, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  let calls = 0
  pc.gate.wait = async () => {
    if ((calls += 1) === 3) google.box.down = 'offline'
  }
  await pc.sync.syncNow()
  expect(pc.local.state).toMatchObject(merged)
  pc.gate.wait = async () => undefined
  google.box.down = null
  google.put(first, NOW + 3 * MINUTE)
  pc.clock.at = NOW + 4 * MINUTE
  await pc.sync.syncNow()
  for (const state of [pc.local.state as AppState, inDrive(google)]) {
    expect([state.notes, state.flags]).toEqual([{ KO: 'from the first' }, {}])
  }
})

// The first two computers each upload a change after a copy. That copy is put back in Drive, and the third computer,
// which saw neither change, uploads one over it.
const putBackUnder = async () => {
  const { google, pc, other } = await pair()
  const third = computer(google)
  await third.signIn()
  const first = google.raw() as string
  await sends(pc, noted('after it'), NOW + MINUTE)
  other.clock.at = NOW + 2 * MINUTE
  await other.sync.syncNow()
  await sends(other, { flags: { KO: 'red' } }, NOW + 3 * MINUTE)
  google.put(first, NOW + 4 * MINUTE)
  await sends(third, { theme: 'light' }, NOW + 5 * MINUTE)
  return { google, pc, other, third }
}

test.each([
  ['first', false],
  ['second', false],
  ['first', true],
  ['second', true],
])('Should leave in every computer a version put back under an upload, when the %s looks first (a change waiting: %s)', async (who, waiting) => {
  const { google, pc, other, third } = await putBackUnder()
  if (waiting) other.edit({ timeframe: 'W' }, NOW + 6 * MINUTE)
  pc.clock.at = other.clock.at = third.clock.at = NOW + 7 * MINUTE
  const order = who === 'first' ? [pc, other] : [other, pc]
  for (const computer of [...order, third, ...order, third]) {
    expect(await computer.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  }
  const back = { theme: 'light', timeframe: waiting ? 'W' : DEFAULT_STATE.timeframe }
  for (const state of [pc.local.state, other.local.state, third.local.state, inDrive(google)]) {
    expect(state).toMatchObject(back)
    expect([state?.notes, state?.flags]).toEqual([{}, {}])
  }
})

test('Should still know a version was put back once Drive no longer lists the first time it had it', async () => {
  const { google, pc } = await putBackUnder()
  // What is listed starts at the upload of the first computer: the version put back is the one before it.
  google.box.historyFrom = google.files[0].versions.length - 4
  pc.clock.at = NOW + 7 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect([pc.local.state?.notes, inDrive(google).notes]).toEqual([{}, {}])
})

// A version put back that is older than the copy before the last one of the computer that looks, and is no longer listed
// as it first was. Whoever uploaded over it had seen that copy, so its upload names it, though it was not made over it.
const olderPutBack: [string, () => Promise<{ google: Google; late: Computer }>][] = [
  [
    'a note added after it',
    async () => {
      const { google, pc, other } = await pair()
      const first = google.raw() as string
      await sends(other, 'MSFT', NOW + MINUTE)
      pc.clock.at = NOW + 2 * MINUTE
      await pc.sync.syncNow()
      await sends(pc, noted('after it'), NOW + 3 * MINUTE)
      google.put(first, NOW + 4 * MINUTE)
      await sends(other, { theme: 'light' }, NOW + 5 * MINUTE)
      google.box.historyFrom = 1
      return { google, late: pc }
    },
  ],
  [
    'a note removed after it',
    async () => {
      const { google, pc, other } = await pair()
      await sends(pc, noted('kept'), NOW + MINUTE)
      const back = google.raw() as string
      await sends(pc, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
      other.clock.at = NOW + 3 * MINUTE
      await other.sync.syncNow()
      await sends(pc, { notes: {} }, NOW + 4 * MINUTE)
      google.put(back, NOW + 5 * MINUTE)
      await sends(other, { theme: 'light' }, NOW + 6 * MINUTE)
      google.box.historyFrom = google.files[0].versions.indexOf(back) + 1
      return { google, late: pc }
    },
  ],
  [
    'a flag, with a change merged over it by another computer',
    async () => {
      const { google, pc, other } = await putBackUnder()
      pc.edit({ timeframe: 'W' }, NOW + 6 * MINUTE)
      pc.clock.at = other.clock.at = NOW + 7 * MINUTE
      await pc.sync.syncNow()
      google.box.historyFrom = 1
      return { google, late: other }
    },
  ],
  [
    'notes added after it, when Drive lists 100 versions and the oldest is put back',
    async () => {
      const { google, pc, other } = await pair()
      const notes = (count: number) => ({ notes: Object.fromEntries(Array.from({ length: count }, (_, index) => [`N${index}`, 'x'])) })
      for (let count = 1; count <= 118; count += 1) await sends(pc, notes(count), NOW + count * 1000)
      other.clock.at = NOW + 200_000
      await other.sync.syncNow()
      await sends(pc, notes(119), NOW + 201_000)
      const back = google.files[0].versions.slice(-100)[0]
      google.put(back, NOW + 300_000)
      await sends(other, { theme: 'light' }, NOW + 301_000)
      google.box.historyFrom = google.files[0].versions.length - 100
      return { google, late: pc }
    },
  ],
]

test.each(olderPutBack)('Should ask, not bring back what came after a version put back that Drive trimmed: %s', async (_name, trimmed) => {
  const { google, late } = await trimmed()
  const theirs = google.raw()
  late.clock.at = NOW + 10 * MINUTE
  expect(await late.sync.syncNow()).toMatchObject({ sync: 'choose' })
  expect(google.raw()).toBe(theirs)
}, 30_000)

// Another computer has uploaded over the first one without having seen its last upload, and the first has not looked yet.
const overwritten = async () => {
  const { google, pc, other } = await pair()
  const through = await slowUpload(other, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  await sends(pc, noted('from the first'), NOW + MINUTE)
  await through()
  pc.clock.at = NOW + 10 * MINUTE
  return { google, pc }
}

test('Should bring nothing back once Drive no longer lists the version put back as it first was', async () => {
  const { google, pc, other } = await pair()
  const third = computer(google)
  await third.signIn()
  // The first computer never sees the version that is put back later, only the ones before and after it.
  await sends(other, 'MSFT', NOW + MINUTE)
  const back = google.raw() as string
  third.clock.at = NOW + 2 * MINUTE
  await third.sync.syncNow()
  await sends(other, noted('after it'), NOW + 3 * MINUTE)
  pc.clock.at = NOW + 4 * MINUTE
  await pc.sync.syncNow()
  google.put(back, NOW + 5 * MINUTE)
  await sends(third, { theme: 'light' }, NOW + 6 * MINUTE)
  // Drive has dropped the two oldest versions: the one both started from, and the one put back as it first was.
  google.box.historyFrom = 2
  const theirs = google.raw()
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'choose' })
  expect(google.raw()).toBe(theirs)
})

test.each<[string, (google: Google) => void]>([
  ['cannot be read', (google) => (google.box.noHistory = true)],
  ['no longer lists the last copy of this computer', (google) => (google.box.historyFrom = google.files[0].versions.length - 1)],
])('Should ask, bringing nothing back, when the history of Drive %s', async (_name, lose) => {
  const { google, pc } = await overwritten()
  lose(google)
  const theirs = google.raw()
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'choose' })
  expect(pc.local.state).toMatchObject(noted('from the first'))
  expect(pc.local.state?.flags).toEqual({})
  expect(google.raw()).toBe(theirs)
})

test('Should look again when Drive changes before its history is read', async () => {
  const { google, pc } = await overwritten()
  const later = withField(google.raw() as string, { timeframe: 'W' })
  let calls = 0
  // The file is found and its copy read, and another upload lands before the history is.
  pc.gate.wait = async () => {
    if ((calls += 1) === 3) google.put(later, NOW + 9 * MINUTE)
  }
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(pc.local.state).toMatchObject({ ...merged, timeframe: 'W' })
  expect(inDrive(google)).toMatchObject({ ...merged, timeframe: 'W' })
})

test('Should ask when the history of Drive does not end in the copy it holds', async () => {
  const { google, pc } = await overwritten()
  const theirs = google.raw()
  const { drive } = google
  // As a history that lags behind the file.
  google.drive = (...args) => {
    const real = drive(...args)
    return { ...real, revisions: async (id) => (await real.revisions(id))?.slice(0, -1) ?? null }
  }
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'choose' })
  expect(google.raw()).toBe(theirs)
})

test('Should upload a merge even if the record of what it took cannot be written', async () => {
  const { google, pc } = await diverged()
  pc.account.refuses = true
  await pc.sync.syncNow()
  expect(inDrive(google)).toMatchObject(merged)
})

test('Should ask rather than merge from copies older than the last sync, left by a failed write', async () => {
  const { google, pc, other } = await pair()
  pc.base.refuses = true
  await sends(other, noted('from the second'), NOW + MINUTE)
  pc.clock.at = NOW + 2 * MINUTE
  await pc.sync.syncNow()
  expect(pc.local.state).toMatchObject(noted('from the second'))
  pc.base.refuses = false
  await sends(other, { notes: {} }, NOW + 3 * MINUTE)
  const theirs = google.raw()
  pc.edit({ flags: { KO: 'red' } }, NOW + 4 * MINUTE)
  pc.clock.at = NOW + 4 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'choose' })
  expect(google.raw()).toBe(theirs)
})

test('Should ask when the deleted file of Drive was created again by a computer that never had these settings', async () => {
  const { google, pc } = await synced()
  await sends(pc, noted('from the first'), NOW + MINUTE)
  google.files.splice(0)
  await computer(google, stateWith('NVDA')).signIn()
  const theirs = google.raw()
  pc.clock.at = NOW + 5 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'choose' })
  expect(pc.local.state).toMatchObject(noted('from the first'))
  expect(google.raw()).toBe(theirs)
})

test('Should keep both changes when the deleted file is put back by a computer that had not seen the last one', async () => {
  const { google, pc, other } = await pair()
  await sends(pc, noted('from the first'), NOW + MINUTE)
  google.files.splice(0)
  await sends(other, 'MSFT', NOW + 2 * MINUTE)
  pc.clock.at = NOW + 5 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  await other.sync.syncNow()
  const both = { ...noted('from the first'), symbol: 'MSFT' }
  expect(pc.local.state).toMatchObject(both)
  expect(other.local.state).toMatchObject(both)
  expect(inDrive(google)).toMatchObject(both)
})

test('Should name, in a file put back in Drive, every copy its settings come from', async () => {
  const { google, pc, other } = await pair()
  for (const [turn, symbol] of ['MSFT', 'NVDA', 'TSLA'].entries()) await sends(pc, symbol, NOW + (1 + turn) * MINUTE)
  google.files.splice(0)
  pc.clock.at = NOW + 5 * MINUTE
  await pc.sync.syncNow()
  other.edit({ theme: 'light' }, NOW + 6 * MINUTE)
  other.clock.at = NOW + 6 * MINUTE
  expect(await other.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(other.local.state).toMatchObject({ symbol: 'TSLA', theme: 'light' })
})

// The record the earlier doji left on a computer whose settings and Drive's were those of a symbol.
const recordFor = (text: string) => {
  const hash = hashOf(text)
  return { email: 'ana@example.com', refreshToken: 'saved-refresh', syncedHash: hash, localHash: hash, lineage: '' }
}

const recordOf = (symbol: string) => recordFor(copyOf(symbol))

// A computer upgraded after uploading, with the earlier doji, a copy of that symbol, which then uploads a note.
const upgradedAndNoted = async (google: Google, symbol: string, at: number) => {
  const home = computer(google, stateWith(symbol), recordOf(symbol))
  await home.sync.syncNow()
  await sends(home, noted('from home'), at)
}

test.each([
  ['upgraded after it', false],
  ['upgraded before that', true],
])('Should take without asking, unchanged, what came over a copy of the earlier doji, on a computer %s', async (_name, first) => {
  const google = fakeGoogle()
  google.put(copyOf('KO'), NOW - 5 * MINUTE)
  const laptop = computer(google, stateWith('KO'), recordOf('KO'))
  if (first) await laptop.sync.syncNow()
  // The other computer, still on the earlier doji, uploads.
  google.put(copyOf('AAPL'), NOW - MINUTE)
  await upgradedAndNoted(google, 'AAPL', NOW + MINUTE)
  laptop.clock.at = NOW + 3 * MINUTE
  expect(await laptop.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(laptop.local.state).toMatchObject({ ...noted('from home'), symbol: 'AAPL' })
  expect(inDrive(google)).toMatchObject(noted('from home'))
})

test('Should take without asking, unchanged, what a new computer uploaded over a copy of the earlier doji', async () => {
  const { google, other } = await pair()
  google.put(copyOf('MSFT'), NOW + MINUTE)
  const third = computer(google)
  await third.signIn()
  await sends(third, 'NVDA', NOW + 2 * MINUTE)
  other.clock.at = NOW + 3 * MINUTE
  expect(await other.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(other.local.state?.symbol).toBe('NVDA')
})

test('Should take without asking what was merged over a copy of the earlier doji that this computer never saw', async () => {
  const { google, pc } = await pair()
  google.put(copyOf('MSFT'), NOW + MINUTE)
  // A new computer, whose only copy is one the earlier doji wrote.
  const other = computer(google)
  await other.signIn()
  pc.edit({ theme: 'light' }, NOW + 2 * MINUTE)
  // The earlier doji wrote over its own copy, and the first computer merged into that one.
  google.put(copyOf('NVDA'), NOW + 3 * MINUTE)
  pc.clock.at = NOW + 4 * MINUTE
  await pc.sync.syncNow()
  other.clock.at = NOW + 5 * MINUTE
  expect(await other.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(other.local.state).toMatchObject({ symbol: 'NVDA', theme: 'light' })
})

test('Should take without asking a file put back in Drive by a computer whose copy the earlier doji wrote', async () => {
  const { google, pc, other } = await pair()
  google.put(copyOf('MSFT'), NOW + MINUTE)
  other.clock.at = NOW + MINUTE
  await other.sync.syncNow()
  const fresh = computer(google)
  google.put(copyOf('NVDA'), NOW + 2 * MINUTE)
  await fresh.signIn()
  google.files.splice(0)
  fresh.clock.at = NOW + 3 * MINUTE
  await fresh.sync.syncNow()
  other.clock.at = NOW + 4 * MINUTE
  expect(await other.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(other.local.state?.symbol).toBe('NVDA')
  expect(pc.local.state?.symbol).toBe('KO')
})

test('Should ask when two upgraded computers upload without having seen each other', async () => {
  const google = fakeGoogle()
  google.put(copyOf('KO'), NOW - 5 * MINUTE)
  const pc = computer(google, stateWith('KO'), recordOf('KO'))
  const other = computer(google, stateWith('KO'), recordOf('KO'))
  await pc.sync.syncNow()
  await other.sync.syncNow()
  const through = await slowUpload(other, { flags: { KO: 'red' } }, NOW + 2 * MINUTE)
  await sends(pc, noted('from the first'), NOW + MINUTE)
  await sends(pc, 'MSFT', NOW + 3 * MINUTE)
  await through()
  const theirs = google.raw()
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'choose' })
  expect(pc.local.state).toMatchObject(noted('from the first'))
  expect(google.raw()).toBe(theirs)
})

test('Should take without asking what another upgraded computer uploaded while this one has no copy to merge from', async () => {
  const google = fakeGoogle()
  google.put(copyOf('KO'), NOW - 2 * MINUTE)
  const pc = computer(google, stateWith('KO'), recordOf('KO'))
  const other = computer(google, stateWith('KO'), recordOf('KO'))
  await other.sync.syncNow()
  await sends(other, noted('from the second'), NOW + MINUTE)
  await sends(other, 'MSFT', NOW + 2 * MINUTE)
  pc.clock.at = NOW + 3 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null, replaced: 'copy' })
  expect(pc.local.state).toMatchObject({ ...noted('from the second'), symbol: 'MSFT' })
})

test.each([1, 2, 3])('Should take without asking what three computers uploaded in turn, one on the earlier doji, after %i changes here', async (changes) => {
  const { google, pc, other } = await pair()
  for (let turn = 0; turn < changes; turn += 1) {
    await sends(pc, { notes: { ...pc.local.state?.notes, [`B${turn}`]: 'x' } }, NOW + (turn + 1) * 1000)
  }
  // A computer still on the earlier doji takes Drive's copy and adds a note.
  const taken = inDrive(google)
  google.put(driveTextOf({ ...taken, notes: { ...taken.notes, M: 'x' } }), NOW + MINUTE)
  other.clock.at = NOW + 2 * MINUTE
  await other.sync.syncNow()
  await sends(other, { notes: { ...other.local.state?.notes, D: 'x' } }, NOW + 3 * MINUTE)
  pc.clock.at = NOW + 4 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  const names = [...Array.from({ length: changes }, (_, turn) => `B${turn}`), 'D', 'M']
  expect(Object.keys(pc.local.state?.notes ?? {}).sort()).toEqual(names)
})

test('Should ask nothing of a computer upgraded first when the other writes with the earlier doji and is upgraded', async () => {
  const { google, pc } = await pair()
  await sends(pc, noted('home'), NOW + 1000)
  await sends(pc, 'MSFT', NOW + 2000)
  const text = driveTextOf({ ...inDrive(google), theme: 'light' })
  google.put(text, NOW + MINUTE)
  const laptop = computer(google, stateWith('MSFT', { ...noted('home'), theme: 'light' }), recordFor(text))
  await laptop.sync.syncNow()
  await sends(laptop, 'NVDA', NOW + 2 * MINUTE)
  pc.clock.at = NOW + 3 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(pc.local.state).toMatchObject({ ...noted('home'), symbol: 'NVDA', theme: 'light' })
})

// A computer on the earlier doji takes Drive's copy, changes it and uploads it, telling nothing about it.
const asEarlier = (google: Google, change: Partial<AppState>, at: number) =>
  google.put(driveTextOf({ ...normalizeState(JSON.parse(google.raw() as string)), ...change }), at)

const alerted = (alert: boolean): Partial<AppState> => {
  const line: HorizontalLine = { id: 'h1', kind: 'hline', pane: 'price', timeframe: 'D', value: 60, color: '#FFFFFF', width: 2, pricedAt: '2026-11-01', alert }
  return { lines: { KO: [line] } }
}

test.each<[string, Partial<AppState>, Partial<AppState>, (state: AppState) => unknown]>([
  ['a note added', noted('from the first'), { notes: {} }, (state) => state.notes],
  ['a value changed', { theme: 'light' }, { theme: DEFAULT_STATE.theme }, (state) => state.theme],
  ['an alert turned on', alerted(true), alerted(false), (state) => (state.lines.KO[0] as HorizontalLine).alert === true],
])('Should leave undone %s here when another computer undid it after the earlier doji uploaded', async (_name, made, undone, read) => {
  const { google, pc, other } = await pair()
  await sends(pc, made, NOW + MINUTE)
  asEarlier(google, { flags: { MSFT: 'blue' } }, NOW + 2 * MINUTE)
  other.clock.at = NOW + 3 * MINUTE
  await other.sync.syncNow()
  await sends(other, undone, NOW + 4 * MINUTE)
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  const expected = read(normalizeState(undone))
  expect([read(pc.local.state as AppState), read(inDrive(google))]).toEqual([expected, expected])
})

test('Should leave removed a note the earlier doji removed, whatever another computer uploads over its copy', async () => {
  const { google, pc, other } = await pair()
  await sends(pc, noted('from the first'), NOW + MINUTE)
  asEarlier(google, { notes: {} }, NOW + 2 * MINUTE)
  other.clock.at = NOW + 3 * MINUTE
  await other.sync.syncNow()
  await sends(other, { theme: 'light' }, NOW + 4 * MINUTE)
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect([pc.local.state?.notes, inDrive(google).notes]).toEqual([{}, {}])
})

test('Should leave removed what the earlier doji dropped, though a third computer merges into what the second sent', async () => {
  const { google, pc, other } = await pair()
  const third = computer(google)
  await third.signIn()
  await sends(pc, noted('from the first'), NOW + MINUTE)
  asEarlier(google, { notes: {} }, NOW + 2 * MINUTE)
  other.clock.at = NOW + 3 * MINUTE
  await other.sync.syncNow()
  await sends(other, { theme: 'light' }, NOW + 4 * MINUTE)
  third.edit({ timeframe: 'W' }, NOW + 5 * MINUTE)
  third.clock.at = NOW + 5 * MINUTE
  await third.sync.syncNow()
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(pc.local.state).toMatchObject({ theme: 'light', timeframe: 'W' })
  expect([pc.local.state?.notes, inDrive(google).notes]).toEqual([{}, {}])
})

test('Should take the copy of Drive, keeping a copy of this one, when the earlier doji wrote over a change unseen', async () => {
  const { google, pc, other } = await pair()
  const before = normalizeState(inDrive(google))
  await sends(pc, noted('never seen by the earlier doji'), NOW + MINUTE)
  google.put(driveTextOf({ ...before, flags: { MSFT: 'blue' } }), NOW + 2 * MINUTE)
  other.clock.at = NOW + 3 * MINUTE
  await other.sync.syncNow()
  await sends(other, { theme: 'light' }, NOW + 4 * MINUTE)
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(pc.local.state?.notes).toEqual({})
  expect(pc.local.state).toMatchObject({ flags: { MSFT: 'blue' }, theme: 'light' })
  expect(pc.copies.at(-1)).toMatchObject(noted('never seen by the earlier doji'))
})

test('Should ask when the earlier doji writes again the very copy it made before a change it now undoes', async () => {
  const { google, pc, other } = await upgradedPair()
  await sends(pc, noted('from the first'), NOW + MINUTE)
  asEarlier(google, { notes: {} }, NOW + 2 * MINUTE)
  expect(google.raw()).toBe(copyOf('KO'))
  other.clock.at = NOW + 3 * MINUTE
  await other.sync.syncNow()
  await sends(other, { theme: 'light' }, NOW + 4 * MINUTE)
  const theirs = google.raw()
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'choose' })
  expect(pc.local.state).toMatchObject(noted('from the first'))
  expect(google.raw()).toBe(theirs)
})

test('Should ask when the earlier doji writes one of its copies again after two uploads from here', async () => {
  const { google, pc, other } = await pair()
  asEarlier(google, { flags: { MSFT: 'blue' } }, NOW + MINUTE)
  const earlier = google.raw() as string
  pc.clock.at = NOW + 2 * MINUTE
  await pc.sync.syncNow()
  await sends(pc, noted('from the first'), NOW + 3 * MINUTE)
  other.clock.at = NOW + 4 * MINUTE
  await other.sync.syncNow()
  await sends(pc, { theme: 'light' }, NOW + 5 * MINUTE)
  // The earlier doji takes the last upload and undoes both changes.
  google.put(earlier, NOW + 6 * MINUTE)
  other.clock.at = NOW + 7 * MINUTE
  await other.sync.syncNow()
  await sends(other, { timeframe: 'W' }, NOW + 8 * MINUTE)
  const theirs = google.raw()
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'choose' })
  expect(google.raw()).toBe(theirs)
})

test('Should merge uploads that cross after an upgrade, once both have seen an upload of this doji', async () => {
  const { google, pc, other } = await upgradedPair()
  await sends(pc, { theme: 'light' }, NOW + MINUTE)
  other.clock.at = NOW + 2 * MINUTE
  await other.sync.syncNow()
  const through = await slowUpload(other, { flags: { KO: 'red' } }, NOW + 3 * MINUTE)
  await sends(pc, noted('from the first'), NOW + 4 * MINUTE)
  await through()
  expect(inDrive(google).notes).toEqual({})
  expect(stampIn(google).overEarlier).toBeDefined()
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(pc.local.state).toMatchObject({ ...merged, theme: 'light' })
  expect(inDrive(google)).toMatchObject({ ...merged, theme: 'light' })
})

// The second computer merges what the earlier doji uploaded while the first one was uploading, and its own upload
// waits while the first one uploads again: neither of the two that cross was made over a copy of the earlier doji.
test('Should give back what a computer changed when the one that crosses it had merged a copy of the earlier doji', async () => {
  const { google, pc, other } = await pair()
  const first = await slowUpload(pc, { theme: 'light' }, NOW + MINUTE)
  asEarlier(google, { flags: { MSFT: 'blue' } }, NOW + 2 * MINUTE)
  other.clock.at = NOW + 3 * MINUTE
  await other.sync.syncNow()
  await first()
  const drive = held()
  let calls = 0
  // The second computer has found and read the copy and its history, and its upload waits.
  other.gate.wait = () => ((calls += 1) === 4 ? drive.wait : Promise.resolve())
  other.clock.at = NOW + 4 * MINUTE
  const merging = other.sync.syncNow()
  await idle()
  await sends(pc, noted('from the first'), NOW + 5 * MINUTE)
  expect(inDrive(google)).toMatchObject(noted('from the first'))
  drive.open()
  await merging
  expect(inDrive(google).notes).toEqual({})
  pc.clock.at = NOW + 10 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', choice: null })
  expect(pc.local.state).toMatchObject({ ...noted('from the first'), theme: 'light', flags: { MSFT: 'blue' } })
  expect(inDrive(google)).toMatchObject({ ...noted('from the first'), theme: 'light', flags: { MSFT: 'blue' } })
})

// A computer that has taken a copy of the earlier doji.
const takenFromEarlier = async () => {
  const { google, pc } = await pair()
  asEarlier(google, { flags: { MSFT: 'blue' } }, NOW + MINUTE)
  pc.clock.at = NOW + 2 * MINUTE
  await pc.sync.syncNow()
  return { google, pc }
}

// The file of Drive is gone, and the next look makes another.
const madeAnew = async (google: Google, pc: Computer) => {
  google.files[0].trashed = true
  pc.clock.at = NOW + 4 * MINUTE
  await pc.sync.syncNow()
  return stampIn(google)
}

test('Should name in a file made anew the upload as made from the copy of the earlier doji last synced', async () => {
  const { google, pc } = await takenFromEarlier()
  const stamp = await madeAnew(google, pc)
  expect(stamp.overEarlier).toBe(uploadIn(google))
})

test('Should hand on to a file made anew which upload was made over a copy of the earlier doji', async () => {
  const { google, pc } = await takenFromEarlier()
  await sends(pc, { theme: 'light' }, NOW + 3 * MINUTE)
  const over = uploadIn(google)
  expect(stampIn(google).overEarlier).toBe(over)
  expect((await madeAnew(google, pc)).overEarlier).toBe(over)
})

const copyWith = (change: (copy: Record<string, unknown>) => unknown, over: Partial<AppState> = {}): string =>
  JSON.stringify(change(JSON.parse(driveTextOf(stateWith('KO', over))) as Record<string, unknown>))

test.each([
  ['drawings it cannot read', copyWith((copy) => ({ ...copy, lines: 'oops' }))],
  ['a note that is no text', copyWith((copy) => ({ ...copy, notes: { KO: 5 } }))],
])('Should ask, not merge, when the copy of Drive holds %s', async (_name, text) => {
  const { google, pc } = await synced()
  google.put(text, NOW + MINUTE)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.stored()).toBe(text)
  expect(pc.replaced).toEqual([])
  await choose(pc, 'drive')
  expect(pc.kept).toEqual([text])
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  // Chosen, it is no longer asked about, and the next change goes over it.
  pc.edit('MSFT', NOW + 2 * MINUTE)
  await pc.fire(3_000)
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT')))
})

test('Should keep a copy of the damaged copy of Drive a new computer takes', async () => {
  const google = fakeGoogle()
  const text = copyWith((copy) => ({ ...copy, lines: 'oops' }))
  google.put(text, NOW)
  const pc = computer(google)
  await pc.signIn()
  expect(pc.local.state?.symbol).toBe('KO')
  expect(pc.kept).toEqual([text])
})

test('Should ask when a merge would keep more watchlists than doji does', async () => {
  const some = (prefix: string) => Array.from({ length: 11 }, (_, index) => ({ id: `${prefix}${index}`, name: prefix, items: [] }))
  const { google, pc, other } = await pair()
  google.box.down = 'offline'
  await sends(pc, { watchlists: [...DEFAULT_STATE.watchlists, ...some('a')] }, NOW + MINUTE)
  google.box.down = null
  await sends(other, { watchlists: [...DEFAULT_STATE.watchlists, ...some('b')] }, NOW + 2 * MINUTE)
  google.uploads.splice(0)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose', choice: { local: { lists: 12 }, drive: { lists: 12 } } })
  expect(google.uploads).toEqual([])
  expect(pc.local.state?.watchlists).toHaveLength(12)
})

test('Should keep the fields it does not know through a merge, an upload and a choice of this computer', async () => {
  const { google, pc } = await synced()
  google.put(withField(driveTextOf(stateWith('KO', { flags: { KO: 'red' } })), { future: { a: 1 } }), NOW + 2 * MINUTE)
  pc.edit(noted('here'), NOW + MINUTE)
  await pc.sync.syncNow()
  expect(JSON.parse(google.stored() as string)).toMatchObject({ ...noted('here'), flags: { KO: 'red' }, future: { a: 1 } })
  expect(pc.local.state).toMatchObject({ future: { a: 1 } })
  pc.edit('MSFT', NOW + 3 * MINUTE)
  await pc.fire(3_000)
  expect(JSON.parse(google.stored() as string)).toMatchObject({ symbol: 'MSFT', future: { a: 1 } })
})

test('Should say nothing when all that a merge brings is what doji cannot read', async () => {
  const { google, pc } = await synced()
  google.put(withField(driveTextOf(stateWith('KO')), { future: 1 }), NOW + MINUTE)
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', replaced: null, replacedRev: null })
  expect(pc.local.state).toMatchObject({ symbol: 'KO', future: 1 })
})

test('Should upload this computer with the fields only the copy of Drive had, when chosen', async () => {
  const google = fakeGoogle()
  google.put(withField(driveTextOf(stateWith('NVDA')), { future: 1 }), NOW - MINUTE)
  const pc = computer(google, stateWith('KO'))
  await pc.signIn()
  await choose(pc, 'local')
  expect(JSON.parse(google.stored() as string)).toMatchObject({ symbol: 'KO', future: 1 })
})

test('Should never upload a field typed into the settings of this computer', async () => {
  const google = fakeGoogle()
  const pc = computer(google, { ...stateWith('KO'), token: 'secret' } as unknown as AppState)
  await pc.signIn()
  pc.edit('MSFT', NOW + MINUTE)
  await pc.fire(3_000)
  google.put(driveTextOf(stateWith('MSFT', { flags: { KO: 'red' } })), NOW + 2 * MINUTE)
  pc.edit(noted('here'), NOW + 3 * MINUTE)
  await pc.sync.syncNow()
  expect(google.uploads).toHaveLength(3)
  expect(google.uploads.join()).not.toContain('secret')
  expect(pc.local.state).toMatchObject({ token: 'secret', flags: { KO: 'red' } })
})

test('Should leave a field typed by hand out of the upload that keeps this computer', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('NVDA')), NOW - MINUTE)
  const pc = computer(google, { ...stateWith('KO'), token: 'secret' } as unknown as AppState)
  await pc.signIn()
  await choose(pc, 'local')
  expect(inDrive(google).symbol).toBe('KO')
  expect(google.raw()).not.toContain('secret')
})

test('Should put back in a deleted file of Drive the unknown fields its last copy held', async () => {
  const google = fakeGoogle()
  google.put(withField(driveTextOf(stateWith('KO')), { future: 1 }), NOW - MINUTE)
  const pc = computer(google)
  await pc.signIn()
  // The field is gone from this computer, as after an edit by hand.
  const { future: _gone, ...without } = pc.local.state as AppState & { future?: number }
  pc.local.state = without
  google.files.splice(0)
  await sends(pc, 'MSFT', NOW + MINUTE)
  expect(JSON.parse(google.stored() as string)).toMatchObject({ symbol: 'MSFT', future: 1 })
})

test('Should merge from a copy that leaves settings unsaid as if it held their defaults', async () => {
  const google = fakeGoogle()
  google.put(JSON.stringify({ version: 1, watchlists: DEFAULT_STATE.watchlists, symbol: 'KO' }), NOW - MINUTE)
  const pc = computer(google)
  await pc.signIn()
  pc.edit({ theme: 'light' }, NOW + MINUTE)
  google.put(driveTextOf(stateWith('NVDA')), NOW + 2 * MINUTE)
  await pc.sync.syncNow()
  expect(pc.local.state).toMatchObject({ theme: 'light', symbol: 'NVDA' })
})

test('Should keep the copy before the last one when a look finds that one again', async () => {
  const { google, pc } = await synced()
  const first = google.raw() as string
  pc.account.refuses = true
  await sends(pc, 'MSFT', NOW + MINUTE)
  const second = google.raw() as string
  pc.account.refuses = false
  await pc.sync.syncNow()
  expect(pc.account.saved).toMatchObject({ syncedHash: hashOf(second) })
  expect(pc.base.saved).toEqual({
    current: { hash: hashOf(second), text: second },
    before: { hash: hashOf(first), text: first },
  })
})

test('Should upload a merge with the later of the two times of change', async () => {
  const { google, pc, other } = await pair()
  google.box.down = 'offline'
  await sends(pc, { theme: 'light', ...noted('from the first') }, NOW + MINUTE)
  google.box.down = null
  // All that Drive changed is here already, so the settings of this computer are not written again.
  await sends(other, { theme: 'light' }, NOW + 2 * MINUTE)
  await pc.sync.syncNow()
  expect(inDrive(google)).toMatchObject(noted('from the first'))
  expect(google.files[0].changedAt).toBe(NOW + 2 * MINUTE)
})

test.each([
  ['changed to just what is here', 'MSFT', 'older'],
  ['holds what it held at the last sync', 'KO', null],
] as const)('Should tell of a doji that signs nothing only when Drive %s', async (_name, symbol, other) => {
  const { google, pc } = fromBeforeLineages()
  pc.edit(symbol)
  google.put(driveTextOf(stateWith(symbol)), NOW + MINUTE)
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', otherDoji: other })
})

test('Should sign each upload with its version, its number and the copies of an earlier doji it was made over', async () => {
  const { google, pc } = await synced()
  const first = google.raw() as string
  const { by } = stampIn(google)
  const signed = { format: STATE_FORMAT, version: '0.1.0', holds: STATE_FORMAT, by, seen: [`${by} 1 1`], builtOn: [], untold: [] }
  expect(JSON.parse(first).doji).toEqual(signed)
  await sends(pc, 'MSFT', NOW + MINUTE)
  const second = google.raw() as string
  expect(stampIn(google)).toMatchObject({ by, seen: [`${by} 2 2`], builtOn: [hashOf(first).slice(0, 12)], untold: [] })
  expect(pc.base.saved).toEqual({
    current: { hash: hashOf(second), text: second },
    before: { hash: hashOf(first), text: first },
  })
  expect(pc.account.saved).toMatchObject({ syncedAs: `${by} 2` })
  // An earlier doji writes over it, twice.
  google.put(copyOf('NVDA'), NOW + 2 * MINUTE)
  await pc.sync.syncNow()
  expect(pc.account.saved).not.toHaveProperty('syncedAs')
  await sends(pc, 'TSLA', NOW + 3 * MINUTE)
  expect(stampIn(google)).toMatchObject({ seen: [`${by} 3 3`], untold: [hashOf(copyOf('NVDA'))] })
  google.put(copyOf('AMD'), NOW + 4 * MINUTE)
  await pc.sync.syncNow()
  await sends(pc, 'KO', NOW + 5 * MINUTE)
  expect(stampIn(google)).toMatchObject({ seen: [`${by} 4 4`], untold: [hashOf(copyOf('AMD')), hashOf(copyOf('NVDA'))] })
})

test('Should forget the copies to merge from on signing out and for another account', async () => {
  const { google, pc } = await synced()
  expect(pc.base.saved).not.toBeNull()
  await pc.sync.signOut()
  expect(pc.base.saved).toBeNull()
  await pc.signIn()
  const kept = pc.base.saved
  expect(kept).not.toBeNull()
  google.box.expired = true
  pc.clock.at = NOW + 61 * MINUTE
  await pc.sync.syncNow()
  google.box.expired = false
  await pc.signIn()
  expect(pc.base.saved).toEqual(kept)
  google.box.email = 'luis@example.com'
  google.box.down = 'unavailable'
  await pc.sync.signIn()
  google.box.down = null
  google.put(driveTextOf(stateWith('NVDA')), NOW + 62 * MINUTE)
  await pc.signIn()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(pc.base.saved).toBeNull()
})

const signed = (symbol: string, doji: object): string => withField(driveTextOf(stateWith(symbol)), { doji: { holds: 1, ...doji } })

test.each([
  ['a newer doji', { format: STATE_FORMAT, version: '0.2.0' }, 'newer'],
  ['a newer format', { format: STATE_FORMAT + 1, version: '0.1.0' }, 'newer'],
  ['an older doji', { format: STATE_FORMAT, version: '0.0.9' }, 'older'],
  ['a doji that signs nothing', null, 'older'],
  ['the same doji', { format: STATE_FORMAT, version: '0.1.0' }, null],
] as const)('Should say that another computer writes with %s', async (_name, doji, other) => {
  const { google, pc } = await synced()
  google.put(doji ? signed('NVDA', doji) : driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  pc.clock.at = NOW + 2 * MINUTE
  expect(await pc.sync.syncNow()).toMatchObject({ sync: 'idle', otherDoji: other })
})

test('Should say that another computer has another doji for two weeks, even after one writes as this one does', async () => {
  const { google, pc } = await synced()
  google.put(signed('NVDA', { format: STATE_FORMAT, version: '0.2.0' }), NOW + MINUTE)
  await pc.sync.syncNow()
  pc.clock.at += 14 * 24 * 60 * MINUTE - 1
  expect((await pc.sync.status()).otherDoji).toBe('newer')
  pc.clock.at += 1
  expect((await pc.sync.status()).otherDoji).toBeNull()
  google.put(signed('TSLA', { format: STATE_FORMAT, version: '0.0.9' }), NOW + 2 * MINUTE)
  expect((await pc.sync.syncNow()).otherDoji).toBe('older')
  google.put(signed('AAPL', { format: STATE_FORMAT, version: '0.1.0' }), NOW + 3 * MINUTE)
  expect((await pc.sync.syncNow()).otherDoji).toBeNull()
})

test.each([
  ['the same version as the writer', '0.2.0', null],
  ['a version after the writer', '0.3.0', 'older'],
] as const)('Should compare what another computer writes with the doji running now: %s', async (_name, version, other) => {
  const { google, pc } = await synced()
  google.put(signed('NVDA', { format: STATE_FORMAT, version: '0.2.0' }), NOW + MINUTE)
  expect((await pc.sync.syncNow()).otherDoji).toBe('newer')
  const updated = computer(google, pc.local.state, pc.account.saved, version)
  expect((await updated.sync.status()).otherDoji).toBe(other)
})

test('Should say nothing about versions at the first sync', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('NVDA')), NOW)
  const pc = computer(google)
  await pc.signIn()
  expect((await pc.sync.status()).otherDoji).toBeNull()
})

test('Should tell what it replaced even if the record cannot be written', async () => {
  const { google, pc } = await synced()
  google.put(driveTextOf(stateWith('NVDA')), NOW + MINUTE)
  pc.account.refuses = true
  expect(await pc.sync.syncNow()).toMatchObject({ replaced: 'copy', replacedRev: pc.local.state?.rev })
})

test('Should still say after a restart that Drive replaced the settings', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO')), NOW - MINUTE)
  const pc = await onDisk(google)
  const before = await pc.sync.status()
  expect(before).toMatchObject({ replaced: 'copy', replacedRev: (await pc.store.read()).rev })
  const again = pc.restart()
  expect(await again.sync.status()).toMatchObject({ replaced: 'copy', replacedRev: before.replacedRev })
  await again.sync.signOut()
  expect(await again.sync.status()).toMatchObject({ replaced: null, replacedRev: null })
})

test('Should merge over a real file after a restart, from the copy kept beside it', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO')), NOW - MINUTE)
  const first = await onDisk(google)
  google.box.down = 'offline'
  const shown = await first.store.read()
  await first.saves.save({ ...shown, ...noted('here') }, shown.rev)
  google.box.down = null
  google.put(driveTextOf(stateWith('KO', { flags: { KO: 'red' } })), NOW - MINUTE / 2)
  const again = first.restart()
  await again.sync.syncNow()
  expect(await again.store.read()).toMatchObject({ ...noted('here'), flags: { KO: 'red' } })
  expect(await again.sync.status()).toMatchObject({ sync: 'idle', replaced: 'merge' })
})

// What the person does with the button: go on with what can be read of the file.
const repair = async (store: LocalStateFile): Promise<void> => {
  const problem = await store.read().then(
    () => null,
    (error: unknown) => (error as { problem: { id: string } }).problem,
  )
  expect(await store.repair(problem?.id ?? '')).toBe(true)
}

test.each([
  ['unreadable drawings', (raw: Record<string, unknown>) => ({ ...raw, lines: 'oops' })],
  ['no drawings left', ({ lines: _lines, ...raw }: Record<string, unknown>) => raw],
])('Should hold a settings file edited by hand with %s, and ask once told to open without it', async (_name, damage) => {
  const google = fakeGoogle()
  const lines = normalizeState({ lines: { KO: [{ kind: 'hline', id: 'h', pane: 'price', value: 60 }] } }).lines
  const theirs = driveTextOf(stateWith('KO', { lines }))
  google.put(theirs, NOW - MINUTE)
  const pc = await onDisk(google)
  const edited = JSON.stringify(damage(JSON.parse(await readFile(pc.file, 'utf8')) as Record<string, unknown>))
  await writeFile(pc.file, edited)
  pc.clock.at += 2 * MINUTE
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'held', choice: null })
  expect(await readFile(pc.file, 'utf8')).toBe(edited)
  expect(google.uploads).toEqual([])
  await repair(pc.store)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose', choice: { local: { drawings: 0 }, drive: { drawings: 1 } } })
  expect(google.uploads).toEqual([])
  expect(google.stored()).toBe(theirs)
  expect((await readdir(dirname(pc.file))).filter((name) => name.includes('.bak-')).length).toBeGreaterThan(0)
  await pc.sync.choose('drive', (await pc.sync.status()).choice?.id ?? '')
  expect((await pc.store.read()).lines).toEqual(lines)
})

const armedLine = normalizeState({ lines: { KO: [{ kind: 'hline', id: 'h', pane: 'price', value: 60, alert: true }] } }).lines

// A signed copy of settings with an alert, which an edit by hand then writes as text.
const withAlertAsText = (text: string): string => text.replace(/"alert": ?true/, '"alert": "true"')

test.each([
  ['doji signed', false],
  ['an earlier doji left unsigned', true],
])('Should hold an alert written by hand as text in the settings file %s, and ask once told to go on', async (_name, upgraded) => {
  const google = fakeGoogle()
  const theirs = driveTextOf(stateWith('KO', { lines: armedLine }))
  google.put(theirs, NOW - MINUTE)
  const first = await onDisk(google)
  let text = await readFile(first.file, 'utf8')
  if (upgraded) {
    // The record and the file as the earlier doji wrote them, with no copy of Drive beside them.
    const { doji: _stamp, lineage: _lineage, ...file } = JSON.parse(text) as Record<string, unknown>
    text = JSON.stringify(file, null, 2)
    first.record.saved = recordFor(theirs)
    first.synced.saved = null
  }
  const edited = withAlertAsText(text)
  expect(edited).toContain('"alert": "true"')
  await writeFile(first.file, edited)
  const pc = upgraded ? { ...first, ...first.restart() } : first
  pc.clock.at += 2 * MINUTE
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'held' })
  expect(await readFile(pc.file, 'utf8')).toBe(edited)
  expect(google.uploads).toEqual([])
  await repair(pc.store)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(google.uploads).toEqual([])
  expect(google.stored()).toBe(theirs)
  const copies = (await readdir(dirname(pc.file))).filter((name) => name.includes('.bak-'))
  const texts = await Promise.all(copies.map((name) => readFile(join(dirname(pc.file), name), 'utf8')))
  expect(texts).toContain(edited)
})

test('Should ask before taking a copy of Drive with an alert written as text, and keep it when taken', async () => {
  const { google, pc } = await synced()
  const made = { by: 'a', seen: new Map([['a', 1]]), steps: new Map(), builtOn: [], untold: [] }
  const text = withAlertAsText(driveFileText(docOf(stateWith('KO', { lines: armedLine })), '0.1.0', made))
  expect(text).toContain('"alert": "true"')
  google.put(text, NOW + MINUTE)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  expect(pc.replaced).toEqual([])
  await choose(pc, 'drive')
  expect(pc.kept).toEqual([text])
})

type OddEdit = { lost: boolean; edit: (raw: Record<string, unknown>) => string }

const lostAs = (edit: OddEdit['edit']): OddEdit => ({ lost: true, edit })

const partialAs = (edit: (raw: Record<string, unknown>) => unknown): OddEdit => ({ lost: false, edit: (raw) => JSON.stringify(edit(raw)) })

const oddEdits: [string, OddEdit][] = [
  ['text that is not JSON', lostAs(() => '{ oops')],
  ['an empty object', lostAs(() => '{}')],
  ['no watchlist', lostAs((raw) => JSON.stringify({ ...raw, watchlists: [] }))],
  ['drawings it cannot read', partialAs((raw) => ({ ...raw, lines: 'oops' }))],
  ['a setting gone', partialAs(({ notes: _notes, ...raw }) => raw)],
  ['a theme it does not know', partialAs((raw) => ({ ...raw, theme: 'neon' }))],
  [
    'a list without its symbols',
    partialAs((raw) => ({ ...raw, watchlists: (raw.watchlists as Record<string, unknown>[]).map(({ items: _items, ...list }) => list) })),
  ],
]

const driveStates: [string, (google: Google) => void][] = [
  ['no file', (google) => void google.files.splice(0)],
  ['a copy it cannot read', (google) => google.put('garbage', NOW)],
  ['the copy last synced', () => undefined],
]

const oddCases = oddEdits.flatMap(([file, odd]) =>
  driveStates.flatMap(([drive, leave]) =>
    ['a sync', 'a save'].map((by) => [file, drive, by, odd, leave] as const),
  ),
)

const copyTexts = async (file: string): Promise<string[]> => {
  const copies = (await readdir(dirname(file))).filter((name) => name.includes('.bak-'))
  return Promise.all(copies.map((name) => readFile(join(dirname(file), name), 'utf8')))
}

// A computer in step with a copy of Drive, whose settings file a hand then changes.
const spoiled = async (edit: OddEdit['edit']) => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO', { lines: armedLine, notes: { KO: 'n' } })), NOW - MINUTE)
  const pc = await onDisk(google)
  const shown = await pc.saves.read()
  const whole = await readFile(pc.file, 'utf8')
  const text = edit(JSON.parse(whole) as Record<string, unknown>)
  await writeFile(pc.file, text)
  pc.clock.at += 2 * MINUTE
  return { google, pc, shown, text, whole }
}

test.each(oddCases)('Should upload nothing from a file with %s, with Drive holding %s, on %s', async (_file, drive, by, odd, leave) => {
  const { google, pc, shown, text } = await spoiled(odd.edit)
  leave(google)
  const left = google.raw()
  const restored = odd.lost && drive === 'the copy last synced'
  if (by === 'a save') {
    const sent = pc.saves.save({ ...shown, symbol: 'MSFT' }, shown.rev)
    // A copy brought back first turns the page's save into an old one.
    if (restored) expect(await sent).toEqual({ ok: false, reason: 'conflict' })
    else await expect(sent).rejects.toMatchObject({ problem: expect.any(Object) })
  } else await pc.sync.syncNow()
  expect(google.uploads).toEqual([])
  expect(google.raw()).toBe(left)
  if (restored) {
    expect(await pc.store.read()).toMatchObject({ symbol: 'KO', lines: armedLine, notes: { KO: 'n' } })
    expect(await pc.sync.status()).toMatchObject({ sync: 'idle', replaced: 'restored' })
    expect(await copyTexts(pc.file)).toContain(text)
  } else {
    expect(await pc.sync.status()).toMatchObject({ sync: 'held', choice: null })
    expect(await readFile(pc.file, 'utf8')).toBe(text)
  }
})

test.each(oddEdits)('Should go on by itself, with the same lineage and no question, once a file with %s is corrected by hand', async (_name, odd) => {
  const { google, pc, whole } = await spoiled(odd.edit)
  const away = google.files.splice(0)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'held' })
  google.files.push(...away)
  // Corrected, with a change made along the way, which goes to Drive as any other.
  await writeFile(pc.file, JSON.stringify({ ...(JSON.parse(whole) as object), symbol: 'MSFT' }))
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect((await pc.store.snapshot()).lineage).toBe((JSON.parse(whole) as { lineage: string }).lineage)
  expect(google.stored()).toBe(driveTextOf(stateWith('MSFT', { lines: armedLine, notes: { KO: 'n' } })))
})

test('Should leave the sync record as it was while it holds a file with nothing to bring', async () => {
  const { google, pc } = await spoiled(() => '{ oops')
  google.files.splice(0)
  const record = JSON.stringify(pc.record.saved)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'held' })
  // Only where the file in Drive is may have changed.
  expect({ ...(pc.record.saved as object), fileId: undefined }).toEqual({ ...(JSON.parse(record) as object), fileId: undefined })
})

test('Should drop a question once the file it was asked about cannot be read', async () => {
  const { google, pc } = await spoiled(() => JSON.stringify(stateWith('MSFT')))
  google.put(driveTextOf(stateWith('NVDA')), NOW)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  await writeFile(pc.file, '{ oops')
  google.put('garbage', NOW)
  pc.clock.at += 2 * MINUTE
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'held', choice: null })
  expect(google.uploads).toEqual([])
})

test('Should drop a question once the file turns out to be only partly readable', async () => {
  const { google, pc } = await spoiled(() => JSON.stringify(stateWith('MSFT')))
  google.put(driveTextOf(stateWith('NVDA')), NOW)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'choose' })
  await writeFile(pc.file, JSON.stringify({ ...stateWith('MSFT'), lines: 'oops' }))
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'held', choice: null })
  expect(google.uploads).toEqual([])
})

test('Should arm no retry for a file it holds, and look again when asked', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO')), NOW - MINUTE)
  const pc = computer(google)
  await pc.signIn()
  google.box.down = 'unavailable'
  await pc.sync.syncNow()
  expect(pc.delays()).toContain(30_000)
  google.box.down = null
  pc.local.problem = { id: 'p', kind: 'parts', parts: ['lines'] }
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'held' })
  expect(pc.delays()).toEqual([5 * MINUTE])
  pc.local.problem = null
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle' })
})

test('Should bring back the copy of Drive over a file with nothing to read, though it equals what little is read', async () => {
  const google = fakeGoogle()
  const theirs = driveTextOf(DEFAULT_STATE)
  google.put(theirs, NOW - MINUTE)
  const pc = await onDisk(google)
  const text = '{"version":1,"watchlists":[]}'
  await writeFile(pc.file, text)
  pc.clock.at += 2 * MINUTE
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', replaced: 'restored' })
  expect(JSON.parse(await readFile(pc.file, 'utf8'))).toMatchObject({ watchlists: DEFAULT_STATE.watchlists })
  expect(await copyTexts(pc.file)).toContain(text)
  expect(google.uploads).toEqual([])
})

test('Should upload what it opens without once told to, when Drive has no copy', async () => {
  const { google, pc } = await spoiled((raw) => JSON.stringify({ ...raw, lines: 'oops' }))
  google.files.splice(0)
  await pc.sync.syncNow()
  expect(google.uploads).toEqual([])
  await repair(pc.store)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.stored()).toBe(driveTextOf(stateWith('KO', { notes: { KO: 'n' } })))
})

test.each([
  ['no file', (google: Google) => void google.files.splice(0)],
  ['a copy it cannot read', (google: Google) => google.put('garbage', NOW)],
])('Should upload no defaults after starting over, with Drive holding %s', async (_name, leave) => {
  const { google, pc } = await spoiled(() => '{ oops')
  leave(google)
  const left = google.raw()
  await pc.sync.syncNow()
  await repair(pc.store)
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'idle', choice: null })
  expect(google.uploads).toEqual([])
  expect(google.raw()).toBe(left)
})

test.each(oddEdits.filter(([, odd]) => odd.lost))('Should leave alone a file with %s that is corrected while the copy of Drive is on its way', async (_name, odd) => {
  const { google, pc, whole } = await spoiled(odd.edit)
  google.put(driveTextOf(stateWith('NVDA')), NOW)
  const corrected = JSON.stringify({ ...(JSON.parse(whole) as object), symbol: 'MSFT' })
  let asked = 0
  // The second request is the download, which comes after the file has been looked at.
  pc.gate.wait = async () => {
    asked += 1
    if (asked === 2) await writeFile(pc.file, corrected)
  }
  await pc.sync.syncNow()
  expect(await readFile(pc.file, 'utf8')).toBe(corrected)
  expect((await pc.sync.status()).replaced).not.toBe('restored')
  expect(google.uploads).toEqual([])
})

test.each([
  ['no file', (google: Google) => void google.files.splice(0)],
  ['a copy it cannot read', (google: Google) => google.put('garbage', NOW)],
])('Should look at Drive once a minute, not at each refused save, over a lost file with Drive holding %s', async (_name, leave) => {
  const { google, pc, shown } = await spoiled(() => '{ oops')
  leave(google)
  let requests = 0
  pc.gate.wait = async () => {
    requests += 1
  }
  const save = () => expect(pc.saves.save(shown, shown.rev)).rejects.toThrow()
  await save()
  const oneLook = requests
  expect(oneLook).toBeGreaterThan(0)
  // Two minutes of a page that tries again every five seconds.
  for (let attempt = 0; attempt < 24; attempt += 1) {
    pc.clock.at += 5_000
    await save()
  }
  expect(requests).toBeLessThanOrEqual(3 * oneLook)
  // A copy that turns up is still brought back.
  google.files.splice(0)
  google.files.push({ id: 'file-9', folderId: 'folder-1', text: '', changedAt: NOW, trashed: false, versions: [''] })
  google.put(driveTextOf(stateWith('NVDA')), NOW)
  pc.clock.at += 2 * MINUTE
  await pc.saves.save(shown, shown.rev)
  expect(await pc.store.read()).toMatchObject({ symbol: 'NVDA' })
})

test('Should look at Drive before the first save over a file that has just turned out lost', async () => {
  const { google, pc, shown } = await spoiled((raw) => JSON.stringify(raw))
  await pc.sync.syncNow()
  await writeFile(pc.file, '{ oops')
  google.put(driveTextOf(stateWith('NVDA')), NOW)
  // Drive was looked at a moment ago.
  expect(await pc.saves.save(shown, shown.rev)).toEqual({ ok: false, reason: 'conflict' })
  expect(await pc.store.read()).toMatchObject({ symbol: 'NVDA' })
})

test.each(oddEdits)('Should say that a file with %s is what keeps it from syncing while Google cannot be reached', async (_name, odd) => {
  const { google, pc, text } = await spoiled(odd.edit)
  google.box.down = 'offline'
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'held', choice: null })
  expect(await readFile(pc.file, 'utf8')).toBe(text)
  google.box.down = null
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject(odd.lost ? { sync: 'idle', replaced: 'restored' } : { sync: 'held' })
  expect(google.uploads).toEqual([])
})

test('Should try again, though it holds, when Google could not be reached over a file with nothing to read', async () => {
  const google = fakeGoogle()
  google.put(driveTextOf(stateWith('KO')), NOW - MINUTE)
  const pc = computer(google)
  await pc.signIn()
  pc.local.problem = { id: 'l', kind: 'json', parts: [] }
  google.box.down = 'unavailable'
  await pc.sync.syncNow()
  expect(await pc.sync.status()).toMatchObject({ sync: 'held' })
  expect(pc.delays()).toContain(30_000)
})
