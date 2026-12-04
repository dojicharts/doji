import { symbolsOf } from '../shared/listItems'
import { mergeDocs } from '../shared/mergeState'
import { holdsLists, normalizeState } from '../shared/normalizeState'
import {
  type Made,
  type OtherDoji,
  type StateDoc,
  type Writer,
  completeFields,
  docOf,
  driveFileText,
  isWhole,
  madeOf,
  otherDojiOf,
  sameContent,
  withUnknownFrom,
  withoutStrays,
  writerOf,
} from '../shared/stateDoc'
import type { AppState } from '../shared/types'
import { type AccessToken, type GoogleAuth, googleError, isGoogleError } from './googleAuth'
import type { GoogleClient } from './googleClient'
import type { Drive, DriveFile } from './googleDrive'
import { md5Hex } from './hash'
import { newId } from './random'
import { isMissingSecret } from './secrets'
import { type LocalStateFile, type StateStore, isUnreadableState } from './stateStore'

export type SyncAction = 'none' | 'upload' | 'download' | 'merge' | 'choose'

type SyncSides = {
  local: { exists: boolean; hash: string }
  remote: { hash: string } | null
  // What each side held at the last sync. They differ when this computer writes Drive's copy its own way.
  synced: { remote: string; local: string; as?: string } | null
}

export type GoogleSummary = { lists: number; symbols: number; drawings: number; changedAt: string | null }

// `held`: the settings file cannot be read, so nothing is synced.
export type GoogleSyncState = 'signedOut' | 'waiting' | 'idle' | 'syncing' | 'offline' | 'failed' | 'expired' | 'choose' | 'held'

export type GoogleStatus = {
  configured: boolean
  email: string | null
  sync: GoogleSyncState
  signInUrl: string | null
  lastSyncAt: string | null
  // The id names the two copies described, so that an answer can say which question it is about.
  choice: { id: string; local: GoogleSummary; drive: GoogleSummary } | null
  // The revision at which Drive last changed the settings here, and whether it changed them for its copy, added to them
  // what had changed there, or brought its copy back over settings that could not be read.
  replacedRev: number | null
  replaced: Replaced | null
  // When it did, which records written before this was kept do not tell.
  replacedAt: string | null
  // Another computer writes Drive's copy with a doji of another version.
  otherDoji: OtherDoji | null
}

export type Replaced = 'copy' | 'merge' | 'restored'

export type GoogleKeep = 'local' | 'drive'

export type GoogleAccount = {
  email: string
  refreshToken?: string
  folderId?: string
  fileId?: string
  syncedHash?: string
  // The upload it is, when that copy tells, as "run number".
  syncedAs?: string
  localHash?: string
  // That of the settings of this computer at the last sync, or NO_SETTINGS. Records made before lineages lack it.
  lineage?: string
  lastSyncAt?: string
  replacedRev?: number
  replaced?: Replaced
  replacedAt?: string
  // The doji of another version that last wrote Drive's copy, and when that was seen.
  otherWriter?: string
  otherDojiAt?: string
}

export type GoogleStore = { load: () => Promise<unknown>; save: (account: GoogleAccount) => Promise<void>; clear: () => Promise<void> }

// A copy that Drive held, under Drive's hash of it.
type Held = { hash: string; text: string }

// What Drive held at the last sync, to merge from, and the copy that one came after: a computer that uploads without
// having seen the last sync makes its copy from it.
export type SyncedCopies = { current: Held; before: Held | null }

export type SyncedStore = { load: () => Promise<unknown>; save: (copies: SyncedCopies) => Promise<void>; clear: () => Promise<void> }

export type GoogleSync = {
  status: () => Promise<GoogleStatus>
  signIn: () => Promise<{ url: string }>
  finishSignIn: (query: URLSearchParams) => Promise<void>
  // Who the last sign-in that ended well let in, told once, so that the app can say so when it opens.
  takeArrival: () => string | null
  syncNow: () => Promise<GoogleStatus>
  // Looks at Drive as doji does on its own. True when a look begun from now on compared this computer with Drive and
  // left nothing to ask, so what Drive held is in the settings here.
  lookNow: () => Promise<boolean>
  choose: (keep: GoogleKeep, shown: string) => Promise<GoogleStatus>
  // Forgets the sign-in of this computer only: the other computers go on, and Google is not told.
  signOut: () => Promise<GoogleStatus>
  // Takes the access of doji away in the whole Google account, so every computer has to sign in again.
  revokeAccess: () => Promise<GoogleStatus>
  // Forgets a sign-in under way, and nothing of the account there is.
  cancelSignIn: () => Promise<GoogleStatus>
  localChanged: () => void
  beforeSave: () => Promise<void>
  freshen: () => void
  start: () => Promise<void>
  stop: () => void
}

type SyncDeps = {
  client: GoogleClient | null
  auth: GoogleAuth
  makeDrive: (token: (fresh?: boolean) => Promise<string>) => Drive
  local: Pick<LocalStateFile, 'read' | 'replace' | 'changedAt' | 'snapshot' | 'keepCopy'>
  store: GoogleStore
  base: SyncedStore
  // That of this doji, told to other computers with each upload.
  version: string
  onReplaced: (state: AppState) => void
  now: () => number
  setTimer: (run: () => void, ms: number) => unknown
  clearTimer: (timer: unknown) => void
}

type Place = { folderId: string; file: DriveFile | null }

// The settings of this computer as one look saw them.
type Seen = Awaited<ReturnType<SyncDeps['local']['snapshot']>>

// A copy in Drive that holds readable settings.
type DriveCopy = { text: string; doc: StateDoc; whole: boolean; writer: Writer | null; made: Made | null }

type Question = {
  hash: string
  lineage: Seen['lineage']
  copy: DriveCopy
  choice: NonNullable<GoogleStatus['choice']>
}

// This computer's side of a sync, as far as an upload records it.
type Uploading = { hash: string; changedAt: number; lineage: string | null }

type Alarm = 'upload' | 'retry' | 'pull'

const UPLOAD_DELAY_MS = 3_000
const PULL_EVERY_MS = 5 * 60_000
const RETRY_MIN_MS = 30_000
const RETRY_MAX_MS = 5 * 60_000
const TOKEN_MARGIN_MS = 60_000
const FRESH_MS = 60_000
const SAVE_WAIT_MS = 5_000
const QUICK_FAIL_MS = 1_000
const SAVE_RETRY_MS = 5_000
// Settings on their way to or from Drive for less than this are not worth telling: it would only blink.
const SYNCING_SHOWN_MS = 1_000
const OTHER_DOJI_SHOWN_MS = 14 * 24 * 60 * 60_000
// Runs of doji, and copies of an earlier one, that a copy names at most. One left out costs a question.
const MAX_RUNS = 500
const MAX_UNTOLD = 100
// Copies it is built on that a copy names at most, each by the start of its checksum. One further back costs a question.
const MAX_BUILT_ON = 500
const CHECKSUM_DIGITS = 12
// Looks begun again because Drive changed while its copy was being read.
const LOOK_TRIES = 3
// Recorded in place of a lineage when this computer had no settings. doji gives no file this one.
const NO_SETTINGS = 'none'

// Secrets never live in state.json: they stay in telegram.json, backup.json and google.json, which are never uploaded.
// Any field of the state that must not leave this computer has to be added to this list.
const LOCAL_ONLY_FIELDS = ['rev', 'savedOn']

const KEPT_TEXTS = [
  'refreshToken',
  'folderId',
  'fileId',
  'syncedHash',
  'syncedAs',
  'localHash',
  'lineage',
  'lastSyncAt',
  'replaced',
  'replacedAt',
  'otherWriter',
  'otherDojiAt',
] as const

export const driveTextOf = (state: AppState): string =>
  JSON.stringify(
    Object.fromEntries(Object.entries(normalizeState(state)).filter(([field]) => !LOCAL_ONLY_FIELDS.includes(field))),
    null,
    2,
  )

export const hashOf = md5Hex

export const decideSync = ({ local, remote, synced }: SyncSides): SyncAction => {
  // A computer without settings has only defaults, which go nowhere.
  if (!remote) return local.exists ? 'upload' : 'none'
  if (remote.hash === local.hash) return 'none'
  if (!local.exists) return 'download'
  if (synced === null) return 'choose'
  const localSame = local.hash === synced.local || local.hash === synced.remote
  const remoteSame = remote.hash === synced.remote
  if (localSame) return remoteSame ? 'none' : 'download'
  return remoteSame ? 'upload' : 'merge'
}

export const summaryOf = (state: AppState, changedAt: number | null): GoogleSummary => ({
  lists: state.watchlists.length,
  symbols: new Set(state.watchlists.flatMap((list) => symbolsOf(list.items).map((item) => item.symbol))).size,
  drawings: Object.values(state.lines).reduce((sum, drawings) => sum + drawings.length, 0),
  changedAt: changedAt === null ? null : new Date(changedAt).toISOString(),
})

export const trackSaves = (store: StateStore, hooks: { beforeSave: () => Promise<void>; saved: () => void }): StateStore => ({
  read: store.read,
  save: async (state, baseRev, by) => {
    await hooks.beforeSave()
    const outcome = await store.save(state, baseRev, by)
    if (outcome.ok) hooks.saved()
    return outcome
  },
})

const driveCopyFrom = (text: string): DriveCopy | null => {
  try {
    const raw = JSON.parse(text) as { version?: unknown } | null
    if (raw?.version !== 1 || !holdsLists(raw)) return null
    return { text, doc: docOf(raw), whole: isWhole(raw), writer: writerOf(raw), made: madeOf(raw) }
  } catch {
    return null
  }
}

const heldFrom = (raw: unknown): Held | null => {
  const held = raw as Partial<Record<keyof Held, unknown>> | null
  return typeof held?.hash === 'string' && typeof held.text === 'string' ? { hash: held.hash, text: held.text } : null
}

const copiesFrom = (raw: unknown): SyncedCopies | null => {
  const saved = raw as Partial<Record<keyof SyncedCopies, unknown>> | null
  const current = heldFrom(saved?.current)
  return current ? { current, before: heldFrom(saved?.before) } : null
}

const heldIn = (copies: SyncedCopies | null): Held[] =>
  copies ? [copies.current, copies.before].filter((held): held is Held => held !== null) : []

const docsIn = (copies: SyncedCopies | null): StateDoc[] =>
  heldIn(copies).flatMap((held) => driveCopyFrom(held.text)?.doc ?? [])

// A writer as the record keeps it: empty for a copy that signs nothing.
const writerText = (writer: Writer | null): string => (writer ? `${writer.format} ${writer.version}` : '')

const writerFrom = (text: string): Writer | null => {
  const [format, ...version] = text.split(' ')
  return text === '' ? null : { format: Number(format), version: version.join(' ') }
}

// The local hash covers what this doji reads: whatever else a file holds only ever changes through Drive.
const hashOfDoc = (doc: StateDoc): string => hashOf(driveTextOf(normalizeState(doc.fields)))

type Read = Held & { doc: StateDoc; made: Made | null }

// The copies of Drive this computer's settings come from: those kept here, and the uploads that went into them.
type Line = {
  current: Read
  before: Read | null
  seen: Map<string, number>
  steps: Map<string, number>
  untold: string[]
  cut: number | undefined
}

const readOf = (held: Held): Read[] => {
  const copy = driveCopyFrom(held.text)
  return copy ? [{ ...held, doc: { holds: copy.doc.holds, fields: completeFields(copy.doc) }, made: copy.made }] : []
}

// The highest number of each run in any of them, in the order the runs first appear.
const latestOf = (...several: Map<string, number>[]): Map<string, number> => {
  const latest = new Map<string, number>()
  for (const numbers of several) {
    for (const [run, number] of numbers) latest.set(run, Math.max(number, latest.get(run) ?? 0))
  }
  return latest
}

// The highest of those that are told, if any is.
const highestOf = (...numbers: (number | undefined)[]): number | undefined => {
  const told = numbers.filter((number) => number !== undefined)
  return told.length > 0 ? Math.max(...told) : undefined
}

// Kept copies of another moment than the last sync, as when their file could not be written, say nothing about it.
const lineOf = (copies: SyncedCopies | null, syncedHash: string): Line | null => {
  const [current, before = null] = heldIn(copies).flatMap(readOf)
  if (!current || ![current.hash, before?.hash].includes(syncedHash)) return null
  const kept = before ? [current, before] : [current]
  const seen = latestOf(...kept.map(({ made }) => made?.seen ?? new Map()))
  const steps = latestOf(...kept.map(({ made }) => made?.steps ?? new Map()))
  const untold = [...new Set(kept.flatMap(({ hash, made }) => made?.untold ?? [hash]))]
  return { current, before, seen, steps, untold, cut: highestOf(...kept.map(({ made }) => made?.cut)) }
}

const numberOf = ({ by, seen }: Made): number => seen.get(by) ?? 0

// Whether the uploads that went into a copy include another one.
const includes = (seen: Map<string, number>, made: Made): boolean => (seen.get(made.by) ?? 0) >= numberOf(made)

const comesFrom = (theirs: Made, { hash, made }: Read): boolean =>
  made ? includes(theirs.seen, made) : theirs.untold.includes(hash)

const shortOf = (hash: string): string => hash.slice(0, CHECKSUM_DIGITS)

// Whether theirs has the settings of this copy. The uploads it names do not say: who writes over a version put back names
// too those it had seen, which that version does not come from.
const isBuiltOn = (theirs: Made, { hash }: Read): boolean => theirs.builtOn.includes(shortOf(hash))

// What a copy written over `under` is built on, where `from` is what that one says, and `back` a copy merged back into it.
const builtOnOf = (under: string | undefined, from: Made | null | undefined, back: Read | null): string[] => {
  const latest = [under, back?.hash].flatMap((hash) => (hash === undefined ? [] : [shortOf(hash)]))
  return [...new Set([...latest, ...(from?.builtOn ?? []), ...(back?.made?.builtOn ?? [])])].slice(0, MAX_BUILT_ON)
}

// Whether their copy may come from this one and not name its run: left out for being among the oldest.
const mayLack = (theirs: Made, { made }: Read): boolean =>
  made !== null && theirs.cut !== undefined && !theirs.seen.has(made.by) && (made.steps.get(made.by) ?? 0) <= theirs.cut

// What happened in Drive after the last copy kept here.
type After = 'putBack' | 'overwritten' | 'unknown'

// By the checksums of the history of the file, oldest first. `mine` is that of the last copy kept here, `older` that of
// the one before it, `unstamped` those of copies of an earlier doji, and `sameFile` whether the file is still the one
// this computer knows.
const judged = (
  history: string[] | null,
  mine: string,
  older: string | undefined,
  unstamped: Set<string>,
  sameFile: boolean,
): After => {
  if (!history) return 'unknown'
  const at = history.lastIndexOf(mine)
  // This doji never uploads the same text twice, so one that comes again was put back, unless an earlier doji wrote it:
  // that one may well write it once more. Drive drops the oldest versions first: when it no longer lists ours, all it
  // does list came later.
  const putBack = history.some(
    (hash, index) => index > at && !unstamped.has(hash) && (history.indexOf(hash) < index || (at >= 0 && hash === older)),
  )
  if (putBack) return 'putBack'
  // A version put back after the copy before ours, as it first was, is surely listed only while that copy is.
  const whole = at >= 0 && (older === undefined || history.includes(older))
  // Only doji creates a file it can see, so one created again went over whatever the lost one held.
  return whole || !sameFile ? 'overwritten' : 'unknown'
}

// What both sides come from. Null when nothing tells, so that neither can be merged into the other. `since` is asked only
// when their copy was made without the last one kept here.
const baseOf = async (
  theirs: DriveCopy,
  remoteHash: string,
  synced: NonNullable<SyncSides['synced']>,
  mine: { doc: StateDoc; hash: string },
  line: Line | null,
  since: (line: Line, theirsUntold: string[]) => Promise<After>,
): Promise<StateDoc | null> => {
  if (remoteHash === synced.remote) return theirs.doc
  const unchanged = mine.hash === synced.local || mine.hash === synced.remote ? mine.doc : null
  const latest = line ? line.current.doc : unchanged
  const { made } = theirs
  // An earlier doji tells nothing of what its copy comes from.
  if (!made) return latest
  // The record alone tells which upload was synced when its copy is not kept.
  if (!line && synced.as) {
    const [run, upload] = synced.as.split(' ')
    return (made.seen.get(run) ?? 0) >= Number(upload) ? latest : null
  }
  // Also a copy already taken in here, which someone put back.
  if (line && (comesFrom(made, line.current) || includes(line.seen, made))) return latest
  if (line) {
    const after = await since(line, made.untold)
    // Someone went back to an earlier version after our last copy: theirs stands, as when it is that very copy.
    if (after === 'putBack') return latest
    // Whoever wrote theirs had not seen what came after the copy before our last one, which is then ours to bring back:
    // only if theirs is built on that copy, the history shows nothing was put back, and our last one cannot be among
    // those theirs left out. Not so either if theirs went over a copy of an earlier doji since, or over this very one
    // when it is such a copy: that doji may have seen it, and removed it.
    const { current, before } = line
    const unseen = before && after === 'overwritten' && !mayLack(made, current)
    if (unseen && before.made?.overEarlier === made.overEarlier && isBuiltOn(made, before)) return before.doc
  }
  // Made without seeing them, unless a copy of an earlier doji came in between, and that one tells nothing.
  const [untold] = made.untold
  return untold !== undefined && !line?.untold.includes(untold) ? latest : null
}

// The last sync says nothing about settings of another lineage, as those saved over lost ones are. With no settings
// here at the time, whatever there is now was written over what Drive held. A record from before lineages speaks only
// for settings never written over a loss since: their file keeps none.
const speaksFor = (recorded: string | undefined, lineage: string | null): boolean =>
  recorded === lineage || recorded === NO_SETTINGS || (recorded === undefined && lineage === '')

type InStep = Pick<GoogleAccount, 'syncedHash' | 'syncedAs' | 'localHash'>

// Drive's copy and the settings here that are in step with it.
const inStep = (remote: string, made: Made | null, localHash: string): InStep => ({
  syncedHash: remote,
  syncedAs: made ? `${made.by} ${numberOf(made)}` : undefined,
  localHash,
})

const syncedOf = ({ syncedHash, syncedAs, localHash }: GoogleAccount): SyncSides['synced'] =>
  syncedHash === undefined ? null : { remote: syncedHash, local: localHash ?? syncedHash, as: syncedAs }

const accountFrom = (raw: unknown): GoogleAccount | null => {
  const saved = raw as Partial<Record<keyof GoogleAccount, unknown>> | null
  if (typeof saved?.email !== 'string') return null
  const texts = KEPT_TEXTS.flatMap((field) => (typeof saved[field] === 'string' ? [[field, saved[field]]] : []))
  const replacedRev = typeof saved.replacedRev === 'number' ? { replacedRev: saved.replacedRev } : {}
  return { ...Object.fromEntries(texts), ...replacedRev, email: saved.email }
}

export const createGoogleSync = (deps: SyncDeps): GoogleSync => {
  // Signing in or out starts a new generation: work begun before it must not save or replace anything.
  let generation = 0
  // Names this run among those that upload. A copy of the data folder never carries it along, and an upload that fails
  // ends it.
  const newRun = (): string => newId().slice(-12)
  let run = newRun()
  let uploads = 0
  // The step of the latest upload from here, which the next one comes after even if nothing else tells.
  let lastStep = 0
  // The generation of the sign-in in force. Signing out moves past it at once, so no look starts until the next one.
  let session = 0
  let access: AccessToken | null = null
  let question: Question | null = null
  let answer: ({ keep: GoogleKeep } & Pick<Question, 'hash' | 'lineage' | 'copy'>) | null = null
  let phase: 'idle' | 'offline' | 'failed' | 'held' = 'idle'
  // Told even if the record cannot be written.
  let lastReplaced: { rev: number; how: Replaced; at: string } | null = null
  let finishing = 0
  // Who signed in and has not been told of yet.
  let arrived: string | null = null
  // Work someone has asked for and still waits on.
  let requested = 0
  // Since when the turn under way has been sending settings to Drive or bringing them from it.
  let movingSince: number | null = null
  let retryDelay = 0
  let checkedAt = 0
  // Whether the last look ended well and left nothing to ask.
  let lastLook = false
  let attemptedAt = 0
  let failedFast = false
  // The lost file the last look had nothing to bring over.
  let nothingFor: string | undefined
  let stalledAt = 0
  // Settings being replaced with those of a sync. Signing in or out lets that finish, so nothing changes once it is done.
  let applying: Promise<unknown> = Promise.resolve()
  let running: Promise<void> | null = null
  let queue: Promise<unknown> = Promise.resolve()
  let storeQueue: Promise<unknown> = Promise.resolve()
  let waiting: Promise<void> | null = null
  const alarms = new Map<Alarm, unknown>()

  const load = (): Promise<GoogleAccount | null> => deps.store.load().then(accountFrom, () => null)

  const inStore = (work: () => Promise<void>): Promise<void> => {
    const next = storeQueue.then(work, work)
    storeQueue = next.catch(() => undefined)
    return next
  }

  const remember = (mine: number, change: Partial<GoogleAccount>): Promise<void> =>
    inStore(async () => {
      const account = await load()
      if (mine === generation && account) await deps.store.save({ ...account, ...change })
    })

  const cancel = (alarm: Alarm): void => {
    if (alarms.has(alarm)) deps.clearTimer(alarms.get(alarm))
    alarms.delete(alarm)
  }

  const arm = (alarm: Alarm, ms: number, run: () => void): void => {
    cancel(alarm)
    alarms.set(
      alarm,
      deps.setTimer(() => {
        alarms.delete(alarm)
        run()
      }, ms),
    )
  }

  const cancelAll = (): void => [...alarms.keys()].forEach(cancel)

  const forget = (): void => {
    access = null
    question = null
    answer = null
    nothingFor = undefined
    phase = 'idle'
    retryDelay = 0
  }

  const succeeded = (): void => {
    phase = 'idle'
    retryDelay = 0
    cancel('retry')
    answer = null
  }

  // Ends a look that left nothing to ask.
  const finish = async (mine: number, change: Partial<GoogleAccount>): Promise<void> => {
    await remember(mine, change)
    if (mine !== generation) return
    question = null
    succeeded()
  }

  // As `finish`, once this computer and Drive hold what they should.
  const settle = (mine: number, change: Partial<GoogleAccount>): Promise<void> =>
    finish(mine, { ...change, lastSyncAt: new Date(deps.now()).toISOString() })

  const tokenFor =
    (mine: number) =>
    async (fresh = false): Promise<string> => {
      if (mine !== generation) throw googleError('expired')
      if (!fresh && access && deps.now() < access.expiresAt - TOKEN_MARGIN_MS) return access.accessToken
      // A record that cannot be read fails this look: it does not say that the sign-in ended.
      const refreshToken = (await deps.store.load().then(accountFrom))?.refreshToken
      if (!refreshToken) throw googleError('expired')
      const next = await deps.auth.refresh(refreshToken)
      // Signed out, or in again, while Google answered: nothing more goes to Drive for the earlier sign-in.
      if (mine !== generation) throw googleError('expired')
      access = next
      return next.accessToken
    }

  const locate = async (drive: Drive, mine: number, account: GoogleAccount): Promise<Place> => {
    const known = account.fileId ? await drive.fileInfo(account.fileId) : null
    if (known && account.folderId) return { folderId: account.folderId, file: known }
    const folderId = (await drive.findFolder()) ?? (await drive.createFolder())
    const file = await drive.findFile(folderId)
    await remember(mine, { folderId, fileId: file?.id })
    return { folderId, file }
  }

  const moves = (): void => {
    movingSince ??= deps.now()
  }

  const loadCopies = (): Promise<SyncedCopies | null> => deps.base.load().then(copiesFrom, () => null)

  // A copy that cannot be kept makes doji ask at the next change it cannot place.
  const keepSynced = (mine: number, held: Held, overwritten?: Held): Promise<void> =>
    inStore(async () => {
      const copies = await loadCopies()
      if (mine !== generation || copies?.current.hash === held.hash) return
      await deps.base.save({ current: held, before: overwritten ?? copies?.current ?? null })
    }).catch(() => undefined)

  // The writer is kept, not how it compares: that changes when this computer's doji does.
  const noteWriter = (mine: number, writer: Writer | null): Promise<void> => {
    const differs = otherDojiOf(writer, deps.version) !== null
    const otherWriter = differs ? writerText(writer) : undefined
    const otherDojiAt = differs ? new Date(deps.now()).toISOString() : undefined
    return remember(mine, { otherWriter, otherDojiAt }).catch(() => undefined)
  }

  // `line` is what the settings of this computer come from, `over` the copy written over, when its settings were read,
  // and `back` one of this computer that the other had not seen, whose changes are merged into these settings.
  const upload = async (
    drive: Drive,
    mine: number,
    { folderId, file }: Place,
    doc: StateDoc,
    local: Uploading,
    line: Line | null,
    over?: DriveCopy,
    back: Read | null = null,
  ) => {
    if (mine !== generation) return false
    uploads += 1
    const seen = latestOf(new Map([[run, uploads]]), over?.made?.seen ?? new Map(), line?.seen ?? new Map())
    const overUntold = file && over && !over.made ? [file.hash] : (over?.made?.untold ?? [])
    // What the copy is made from: the one written over, or where there is none to read, the last one synced here.
    const from = over ?? line?.current
    const under = over ? file?.hash : line?.current.hash
    const steps = latestOf(over?.made?.steps ?? new Map(), line?.steps ?? new Map())
    const inherited = highestOf(over?.made?.cut, line?.cut)
    lastStep = Math.max(lastStep, inherited ?? 0, ...steps.values()) + 1
    steps.set(run, lastStep)
    // The runs with the latest uploads are named, so that a copy can tell how recent any it leaves out may be.
    const stepOf = (name: string): number => steps.get(name) ?? 0
    const ranked = [...seen].sort(([a], [b]) => stepOf(b) - stepOf(a))
    const made: Made = {
      by: run,
      seen: new Map(ranked.slice(0, MAX_RUNS)),
      steps,
      builtOn: builtOnOf(under, from?.made, back),
      untold: [...new Set([...overUntold, ...(line?.untold ?? [])])].slice(0, MAX_UNTOLD),
      overEarlier: from && !from.made ? `${run} ${uploads}` : from?.made?.overEarlier,
      cut: highestOf(inherited, ...ranked.slice(MAX_RUNS).map(([name]) => stepOf(name))),
    }
    const text = driveFileText(doc, deps.version, made)
    moves()
    const sending = file ? drive.update(file.id, text, local.changedAt) : drive.create(folderId, text, local.changedAt)
    // One given up may still reach Drive, after the next ones: they must not count it among those that went into them.
    const stored = await sending.catch((error: unknown) => {
      run = newRun()
      uploads = 0
      throw error
    })
    // Drive's own checksum is what the next look compares with, however Drive works it out.
    const overwritten = file && over ? { hash: file.hash, text: over.text } : undefined
    await keepSynced(mine, { hash: stored.hash, text }, overwritten)
    const lineage = local.lineage ?? NO_SETTINGS
    await settle(mine, { fileId: stored.id, ...inStep(stored.hash, made, local.hash), lineage })
    return true
  }

  // Nothing is compared, uploaded or brought while the file here cannot be read. The looks doji takes anyway find out
  // when it can, so none is armed to try again.
  const hold = (): void => {
    question = null
    answer = null
    retryDelay = 0
    failedFast = false
    phase = 'held'
    cancel('retry')
  }

  // With no settings here and none to bring, nothing is synced, and there is nothing to compare the next change with.
  const nothingHere = async (mine: number): Promise<boolean> => {
    await finish(mine, { syncedHash: undefined, syncedAs: undefined, localHash: undefined, lineage: NO_SETTINGS })
    return true
  }

  // With no `how`, nothing doji reads changes, and there is nothing to tell.
  const replaceLocal = (mine: number, doc: StateDoc, baseRev: number, how: Replaced | null, lostId?: string) => {
    const done = (async () => {
      if (mine !== generation) return null
      const outcome = await deps.local.replace(doc, baseRev, lostId)
      if (!outcome.ok) {
        localChanged()
        return null
      }
      deps.onReplaced({ ...normalizeState(doc.fields), rev: outcome.rev })
      if (how && !outcome.quiet) {
        const at = new Date(deps.now()).toISOString()
        lastReplaced = { rev: outcome.rev, how, at }
        await remember(mine, { replacedRev: outcome.rev, replaced: how, replacedAt: at }).catch(() => undefined)
      }
      return outcome
    })()
    applying = done.catch(() => undefined)
    return done
  }

  // Takes Drive's copy as it is. Over a lost file, only if it is still the one looked at: it may be corrected while the
  // copy is on its way.
  const apply = async (mine: number, copy: DriveCopy, hash: string, baseRev: number, lostId?: string): Promise<boolean> => {
    // What cannot be read of it is lost at the next upload, so it is kept here first.
    if (!copy.whole) await deps.local.keepCopy(copy.text)
    const how = lostId === undefined ? 'copy' : 'restored'
    const outcome = await replaceLocal(mine, copy.doc, baseRev, how, lostId)
    if (!outcome) return false
    await keepSynced(mine, { hash, text: copy.text })
    await settle(mine, { ...inStep(hash, copy.made, hashOfDoc(copy.doc)), lineage: outcome.lineage })
    return true
  }

  // What the history of the file in Drive says. Null when Drive has changed since the file was looked at.
  const sinceKept = async (
    drive: Drive,
    file: DriveFile,
    line: Line,
    theirsUntold: string[],
    sameFile: boolean,
  ): Promise<After | null> => {
    const history = await drive.revisions(file.id)
    // One that does not end in the copy looked at says nothing about it.
    if (history && history.at(-1) !== file.hash) return (await drive.fileInfo(file.id))?.hash === file.hash ? 'unknown' : null
    return judged(history, line.current.hash, line.before?.hash, new Set([...line.untold, ...theirsUntold]), sameFile)
  }

  // Resolves to true once this computer and Drive have been compared and the outcome dealt with.
  const reconcile = async (mine: number, account: GoogleAccount, tries = LOOK_TRIES): Promise<boolean> => {
    const drive = deps.makeDrive(tokenFor(mine))
    const place = await locate(drive, mine, account)
    const seen = await deps.local.snapshot()
    nothingFor = undefined
    const { state: current, changedAt, lineage } = seen
    const hash = hashOf(driveTextOf(current))
    const here: Uploading = { hash, changedAt: changedAt ?? deps.now(), lineage }
    const { file } = place
    const synced = speaksFor(account.lineage, lineage) ? syncedOf(account) : null
    // What little is read of a lost file is no copy of anything: a copy of Drive that equals it is brought over it too.
    const side = { exists: changedAt !== null, hash: seen.lost ? '' : hash }
    const action = decideSync({ local: side, remote: file, synced })
    // With nothing to bring over a lost file, there is nothing to do but hold: what the last sync recorded stays, for the
    // file to be compared with once it is corrected.
    const nothingToBring = async (): Promise<boolean> => {
      if (!seen.lost) return nothingHere(mine)
      nothingFor = seen.lostId
      hold()
      return true
    }
    const copies = await loadCopies()
    // Settings written where there were none come from no copy kept here.
    const line = synced && account.lineage !== NO_SETTINGS ? lineOf(copies, synced.remote) : null
    // This computer's settings where Drive has no copy to go over: what the last one held beyond them is added.
    const alone = (): StateDoc => {
      const going = withoutStrays(seen.doc, docsIn(copies))
      const latest = copies ? driveCopyFrom(copies.current.text) : null
      return latest ? withUnknownFrom(going, latest.doc) : going
    }
    if (!file) return action === 'none' ? nothingToBring() : upload(drive, mine, place, alone(), here, line)
    if (action === 'none') {
      const identical = file.hash === hash
      if (identical && lineage !== null) await keepSynced(mine, { hash, text: driveTextOf(current) })
      // Drive changed to just what is here, written by a doji that signs nothing.
      if (identical && synced && synced.remote !== hash) await noteWriter(mine, null)
      await settle(mine, { ...(identical ? inStep(hash, null, hash) : {}), lineage: lineage ?? NO_SETTINGS })
      return true
    }
    // This computer's settings over Drive's copy, which keeps the fields they say nothing about.
    const instead = (copy: DriveCopy): StateDoc =>
      withUnknownFrom(withoutStrays(seen.doc, [copy.doc, ...docsIn(copies)]), copy.doc)
    // An answer counts only for the settings it was given about, not for others saved over their loss.
    const answered = answer?.hash === file.hash && answer.lineage === lineage ? answer : null
    if (answered?.keep === 'local') {
      return upload(drive, mine, place, instead(answered.copy), here, line, answered.copy)
    }
    const known = [question && { hash: question.hash, text: question.copy.text }, copies?.current].find((held) => held?.hash === file.hash)
    if (!known) moves()
    const text = known?.text ?? (await drive.download(file.id))
    // Another upload may come between the two requests, and the copy read would pass for the one before it. A copy
    // whose own checksum is the one told is spared asking again.
    if (!known && hashOf(text) !== file.hash && (await drive.fileInfo(file.id))?.hash !== file.hash) {
      if (tries <= 1) throw googleError('unavailable')
      return reconcile(mine, account, tries - 1)
    }
    const theirs = driveCopyFrom(text)
    if (!theirs) return changedAt === null ? nothingToBring() : upload(drive, mine, place, alone(), here, line)
    if (synced && file.hash !== synced.remote) await noteWriter(mine, theirs.writer)
    if (changedAt === null || answered?.keep === 'drive') return apply(mine, theirs, file.hash, current.rev, seen.lostId)
    // A copy that cannot be read in full is not merged: what it lacks would pass for removed.
    if (synced && (theirs.whole || file.hash === synced.remote)) {
      let changed = false
      const base = await baseOf(theirs, file.hash, synced, { doc: seen.doc, hash }, line, async (kept, untold) => {
        const after = await sinceKept(drive, file, kept, untold, file.id === account.fileId)
        changed = after === null
        return after ?? 'unknown'
      })
      if (changed) {
        if (tries <= 1) throw googleError('unavailable')
        return reconcile(mine, account, tries - 1)
      }
      const merged = base && mergeDocs(base, seen.doc, theirs.doc, file.changedAt > changedAt ? 'theirs' : 'mine')
      if (merged) {
        let after = here
        // This computer first: a save made between an upload and this would look like it undid what was merged.
        if (!sameContent(merged, seen.doc)) {
          const mergedHash = hashOfDoc(merged)
          const how = mergedHash === hash ? null : sameContent(merged, theirs.doc) ? 'copy' : 'merge'
          const outcome = await replaceLocal(mine, merged, current.rev, how)
          if (!outcome) return false
          after = { hash: mergedHash, changedAt: Math.max(changedAt, file.changedAt), lineage: outcome.lineage ?? null }
        }
        const going = withoutStrays(merged, [theirs.doc, ...docsIn(copies)])
        if (!sameContent(going, theirs.doc)) {
          const at = Math.max(after.changedAt, file.changedAt)
          // This computer holds Drive's copy now, so the next look starts from it if the upload fails.
          if (file.hash !== synced.remote) {
            await keepSynced(mine, { hash: file.hash, text: theirs.text })
            const lineageNow = after.lineage ?? NO_SETTINGS
            const taken = { ...inStep(file.hash, theirs.made, hashOfDoc(theirs.doc)), lineage: lineageNow }
            await remember(mine, taken).catch(() => undefined)
          }
          // Merged from the copy before our last one: what the last one added to it goes back up.
          const back = line && base === line.before?.doc ? line.current : null
          return upload(drive, mine, place, going, { ...after, changedAt: at }, line, theirs, back)
        }
        await keepSynced(mine, { hash: file.hash, text: theirs.text })
        await settle(mine, { ...inStep(file.hash, theirs.made, after.hash), lineage: after.lineage ?? NO_SETTINGS })
        return true
      }
    }
    if (theirs.whole && sameContent(withoutStrays(seen.doc, [theirs.doc, ...docsIn(copies)]), theirs.doc)) {
      await keepSynced(mine, { hash: file.hash, text: theirs.text })
      await settle(mine, { ...inStep(file.hash, theirs.made, hash), lineage: lineage ?? NO_SETTINGS })
      return true
    }
    if (mine !== generation) return false
    succeeded()
    const drivesState = normalizeState(theirs.doc.fields)
    question = {
      hash: file.hash,
      lineage,
      copy: theirs,
      choice: { id: hashOf(`${file.hash}\n${hash}`), local: summaryOf(current, changedAt), drive: summaryOf(drivesState, file.changedAt) },
    }
    return true
  }

  const failed = async (mine: number, error: unknown): Promise<void> => {
    if (mine !== generation) return
    if (isGoogleError(error) && error.kind === 'expired') {
      forget()
      cancel('retry')
      await remember(mine, { refreshToken: undefined })
      return
    }
    if (isUnreadableState(error)) return hold()
    const unreached = isGoogleError(error) && (error.kind === 'offline' || error.kind === 'unavailable')
    const quick = deps.now() - attemptedAt < QUICK_FAIL_MS
    failedFast = unreached && quick
    if (unreached && !quick) stalledAt = deps.now()
    // Whatever went wrong with Drive, a file that cannot be read is what keeps this computer from syncing. It tries
    // again all the same, for a file with nothing to read to get Drive's copy back.
    const unreadable = await deps.local.read().then(() => false, isUnreadableState)
    if (mine !== generation) return
    if (unreadable) {
      question = null
      answer = null
    }
    const offline = isGoogleError(error) && error.kind === 'offline'
    phase = unreadable ? 'held' : offline ? 'offline' : 'failed'
    retryDelay = retryDelay ? Math.min(retryDelay * 2, RETRY_MAX_MS) : RETRY_MIN_MS
    arm('retry', retryDelay, background)
  }

  const look = async (): Promise<void> => {
    const mine = generation
    if (mine !== session) return
    const account = await load()
    if (mine !== generation || !account?.refreshToken) return
    await reconcile(mine, account)
      .then((compared) => {
        if (!compared || mine !== generation) return
        checkedAt = deps.now()
        failedFast = false
        lastLook = question === null
      })
      .catch((error: unknown) => failed(mine, error))
  }

  const runCycle = (): Promise<void> => {
    attemptedAt = deps.now()
    lastLook = false
    const cycle = look().finally(() => {
      running = null
    })
    running = cycle
    return cycle
  }

  const inTurn = (work: () => Promise<void>): Promise<void> => {
    const next = queue.then(work, work).finally(() => {
      movingSince = null
    })
    queue = next.catch(() => undefined)
    return next
  }

  const requestCycle = (): Promise<void> => {
    if (!deps.client) return Promise.resolve()
    waiting ??= inTurn(() => {
      waiting = null
      return runCycle()
    })
    return waiting
  }

  const background = (): void => {
    requestCycle().catch(() => undefined)
  }

  // Whoever asked is told at once that doji is on it, unlike a look doji takes on its own.
  const whileRequested = async (work: Promise<void>): Promise<void> => {
    requested += 1
    try {
      await work
    } finally {
      requested -= 1
    }
  }

  const localChanged = (): void => {
    if (deps.client) arm('upload', UPLOAD_DELAY_MS, background)
  }

  const stale = (): boolean => deps.client !== null && question === null && deps.now() - checkedAt >= FRESH_MS

  const attemptDue = (ms = FRESH_MS): boolean => deps.now() - attemptedAt >= ms

  const endsWithin = async (ms: number, work: Promise<void>): Promise<boolean> => {
    let timer: unknown
    const limit = new Promise<boolean>((done) => {
      timer = deps.setTimer(() => done(false), ms)
    })
    const ended = await Promise.race([work.then(() => true, () => true), limit])
    deps.clearTimer(timer)
    return ended
  }

  // A change made on old settings would win over newer ones in Drive, so a save first waits for a look at Drive.
  const beforeSave = async (): Promise<void> => {
    if (!deps.client) return
    const mine = generation
    // With no settings here, Drive is looked at however recent the last look, so that its copy comes back before this
    // save writes over the defaults. A save over a file with nothing to read is refused instead, and tried again and
    // again: once a look has had nothing to bring over that file, its saves wait their turn like the others.
    const none = await deps.local.changedAt().then((at) => at === null, () => false)
    const lostId = none ? await deps.local.snapshot().then((seen) => seen.lostId, () => undefined) : undefined
    const missing = none && (lostId === undefined || lostId !== nothingFor)
    if (missing) checkedAt = 0
    // Once Drive has not answered in time, saves stop waiting for it for a minute.
    if (!stale() || deps.now() - stalledAt < FRESH_MS || !(await load())?.refreshToken) return
    const underway = running
    // A failure that came back at once costs a save next to nothing to try again, as when a computer has just woken.
    const spacing = missing ? 0 : failedFast ? SAVE_RETRY_MS : FRESH_MS
    const cycle = underway ?? (attemptDue(spacing) ? requestCycle() : null)
    // A look already under way has used up part of the wait.
    const left = underway ? SAVE_WAIT_MS - (deps.now() - attemptedAt) : SAVE_WAIT_MS
    // A wait begun before signing in or out says nothing about the sign-in there is now.
    if (cycle && left > 0 && !(await endsWithin(left, cycle)) && mine === generation) stalledAt = deps.now()
  }

  const freshen = (): void => {
    if (stale() && !running && attemptDue()) background()
  }

  const pullLater = (): void =>
    arm('pull', PULL_EVERY_MS, () => {
      pullLater()
      background()
    })

  // A look that finds nothing to move says nothing, so what is shown does not change for it.
  const syncing = (): boolean => requested > 0 || (movingSince !== null && deps.now() - movingSince >= SYNCING_SHOWN_MS)

  const status = async (): Promise<GoogleStatus> => {
    const signedOut: GoogleStatus = {
      configured: deps.client !== null,
      email: null,
      sync: 'signedOut',
      signInUrl: null,
      lastSyncAt: null,
      choice: null,
      replacedRev: null,
      replaced: null,
      replacedAt: null,
      otherDoji: null,
    }
    if (!deps.client) return signedOut
    const wasFinishing = finishing > 0
    const account = await load()
    const signInUrl = deps.auth.pendingUrl()
    const replacedRev = lastReplaced?.rev ?? account?.replacedRev ?? null
    const replaced = replacedRev === null ? null : (lastReplaced?.how ?? account?.replaced ?? 'copy')
    const replacedAt = replacedRev === null ? null : (lastReplaced?.at ?? account?.replacedAt ?? null)
    const recent = deps.now() - Date.parse(account?.otherDojiAt ?? '') < OTHER_DOJI_SHOWN_MS
    const writer = recent ? account?.otherWriter : undefined
    const otherDoji = writer === undefined ? null : otherDojiOf(writerFrom(writer), deps.version)
    const email = account?.email ?? null
    const known = { ...signedOut, email, signInUrl, lastSyncAt: account?.lastSyncAt ?? null, replacedRev, replaced, replacedAt, otherDoji }
    if (signInUrl || wasFinishing || finishing > 0) return { ...known, sync: 'waiting' }
    if (!account) return known
    if (!account.refreshToken) return { ...known, sync: 'expired' }
    if (question) return { ...known, sync: 'choose', choice: question.choice }
    return { ...known, sync: syncing() ? 'syncing' : phase }
  }

  const signIn = async (): Promise<{ url: string }> => {
    if (!deps.client) throw googleError('not_configured')
    return { url: await deps.auth.start() }
  }

  const finishSignIn = async (query: URLSearchParams): Promise<void> => {
    const mine = generation
    finishing += 1
    try {
      const tokens = await deps.auth.finish(query)
      const email = await deps.makeDrive(async () => tokens.accessToken).email()
      await applying
      if (mine !== generation) throw googleError('invalid_state')
      generation += 1
      const signedIn = generation
      session = signedIn
      forget()
      cancel('retry')
      access = tokens
      checkedAt = 0
      attemptedAt = 0
      failedFast = false
      stalledAt = 0
      await inStore(async () => {
        const before = await load()
        if (signedIn !== generation) return
        const record = before?.email === email ? before : null
        // The copies kept for another account say nothing about this one's file.
        if (!record) await deps.base.clear().catch(() => undefined)
        await deps.store.save({ ...record, email, refreshToken: tokens.refreshToken })
      })
      pullLater()
      // The first look, which the person who signed in waits for.
      whileRequested(requestCycle()).catch(() => undefined)
      if (signedIn === generation) arrived = email
    } finally {
      finishing -= 1
    }
  }

  const takeArrival = (): string | null => {
    const email = arrived
    arrived = null
    return email
  }

  const syncNow = async (): Promise<GoogleStatus> => {
    await whileRequested(requestCycle())
    return status()
  }

  // Looks run one after another, and a request never joins one under way.
  const lookNow = async (): Promise<boolean> => {
    if (!deps.client) return false
    await requestCycle()
    return lastLook
  }

  const choose = async (keep: GoogleKeep, shown: string): Promise<GoogleStatus> => {
    const answering = inTurn(async () => {
      const asked = question
      // An answer to another question than the one asked now is dropped, and the person sees the new one.
      const mine = generation
      if (mine !== session || !asked || asked.choice.id !== shown) return
      // Drive's copy is about to be written over: it is kept here first, and nothing changes if that fails.
      if (keep === 'local') await deps.local.keepCopy(asked.copy.text)
      if (mine !== generation) return
      question = null
      answer = { keep, hash: asked.hash, lineage: asked.lineage, copy: asked.copy }
      if (keep === 'local') return runCycle()
      await deps.local
        .read()
        .then(async (current) => {
          await apply(mine, asked.copy, asked.hash, current.rev)
        })
        .catch((error: unknown) => failed(mine, error))
    })
    await whileRequested(answering)
    return status()
  }

  const signOut = async (): Promise<GoogleStatus> => {
    // Nothing starts from here on: only what is already being written is waited for.
    generation += 1
    const mine = generation
    // A Google page still open must not sign this computer back in.
    deps.auth.cancel()
    arrived = null
    await applying
    cancelAll()
    forget()
    lastReplaced = null
    failedFast = false
    await inStore(async () => {
      await deps.store.clear()
      await deps.base.clear().catch(() => undefined)
    }).catch((error: unknown) => {
      // Still signed in, so sync goes on, unless signing in or out has been asked for again since.
      if (mine === generation) {
        session = mine
        pullLater()
        background()
      }
      throw error
    })
    return status()
  }

  // Google is told first: when it cannot be, this computer stays signed in and nothing changes. A record that cannot be
  // read fails the same way, instead of signing out without having taken anything away.
  const revokeAccess = async (): Promise<GoogleStatus> => {
    const account = await deps.store.load().then(accountFrom, (error: unknown) => {
      // No sign-in at all has no access to take away.
      if (isMissingSecret(error)) return null
      throw error
    })
    if (account?.refreshToken) await deps.auth.revoke(account.refreshToken)
    return signOut()
  }

  const cancelSignIn = async (): Promise<GoogleStatus> => {
    deps.auth.cancel()
    return status()
  }

  const start = (): Promise<void> => {
    if (deps.client) pullLater()
    return requestCycle()
  }

  return { status, signIn, finishSignIn, takeArrival, syncNow, lookNow, choose, signOut, revokeAccess, cancelSignIn, localChanged, beforeSave, freshen, start, stop: cancelAll }
}
