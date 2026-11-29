import { randomUUID } from 'node:crypto'
import { access, copyFile, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { mergeOver } from '../shared/mergeState'
import { holdsLists, normalizeState } from '../shared/normalizeState'
import { STATE_FORMAT, type StateDoc, completeFields, docOf, holdsOf, isWhole, knownOf, unknownOf } from '../shared/stateDoc'
import { isRecord } from '../shared/stateShape'
import type { AppState } from '../shared/types'
import { writeAtomic } from './atomicWrite'

// A superseded save wrote nothing: the same page had already written a newer one. The lineage is that of the file
// written.
export type SaveOutcome = { ok: true; rev: number; lineage?: string; superseded?: true } | { ok: false; reason: 'conflict' }

// The page a save comes from, and which of that page's sends it is.
export type SaveBy = { page: string; seq: number }

export type StateStore = {
  read: () => Promise<AppState>
  save: (state: AppState, baseRev: number, by?: SaveBy) => Promise<SaveOutcome>
}

export type LocalStateFile = StateStore & {
  // Writes settings brought from elsewhere over these, which are copied first.
  replace: (doc: StateDoc, baseRev: number) => Promise<SaveOutcome>
  // Keeps settings from elsewhere, as they came, among the copies of what was replaced.
  keepCopy: (text: string) => Promise<void>
  // Null when there is no file, or none that can be read as settings.
  changedAt: () => Promise<number | null>
  // The settings, as read and as the file states them, the time they changed and their lineage as they stand together,
  // with no save in between. Time and lineage are null while there are no settings. A file that cannot be read in full
  // is first copied aside and written again with what can be read, under another lineage.
  snapshot: () => Promise<{ state: AppState; doc: StateDoc; changedAt: number | null; lineage: string | null }>
}

// The saves a page has written in a row, with nobody else's in between: the revision the first was based on, and the
// number and revision of the latest.
type Run = SaveBy & { from: number; last: number }

const BACKUPS_KEPT = 7
const REPLACED_KEPT = 10

const isMissing = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === 'ENOENT'

const twoDigits = (value: number): string => String(value).padStart(2, '0')

const localDay = (date: Date): string =>
  `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`

const localTime = (date: Date): string => [date.getHours(), date.getMinutes(), date.getSeconds()].map(twoDigits).join('')

const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  )

const asRegExpText = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const byAge = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true })

// A file read with the default lists holds no settings: doji never writes one without lists of its own.
const holdsSettings = (text: string): boolean => {
  try {
    return holdsLists(JSON.parse(text))
  } catch {
    return false
  }
}

// What a file holds, when it is a JSON object.
const objectIn = (text: string | null): Record<string, unknown> | null => {
  try {
    const raw: unknown = JSON.parse(text ?? '')
    return isRecord(raw) ? raw : null
  } catch {
    return null
  }
}

// What a write leaves in the file, apart from what the file keeps about itself.
type Content = { holds: number; fields: Record<string, unknown> }

// A save changes what this doji reads. Whatever else the file holds stays in it.
const saved = (state: AppState, file: Record<string, unknown> | null): Content => {
  const holds = Math.max(STATE_FORMAT, holdsOf(file))
  const save = knownOf(normalizeState(state))
  if (holds === STATE_FORMAT) return { holds, fields: { ...save, ...unknownOf(file ?? {}) } }
  const newer = docOf(file)
  return { holds, fields: mergeOver(newer.fields, knownOf(normalizeState(file)), save) }
}

// Settings from elsewhere take the place of the ones in the file, which keeps the fields they say nothing about.
const brought = (doc: StateDoc, file: Record<string, unknown> | null): Content => ({
  holds: Math.max(STATE_FORMAT, doc.holds, holdsOf(file)),
  fields: { ...unknownOf(file ?? {}), ...completeFields(doc) },
})

// A text the file keeps beside the state, empty when it has none.
const keptIn = (text: string, field: 'savedOn' | 'lineage'): string => {
  try {
    const value = (JSON.parse(text) as Record<string, unknown> | null)?.[field]
    return typeof value === 'string' ? value : ''
  } catch {
    return ''
  }
}

export const createStateStore = (file: string, now: () => Date = () => new Date()): LocalStateFile => {
  const dir = dirname(file)
  const backupPrefix = `${basename(file)}.bak-`
  const replacedPattern = new RegExp(`^${asRegExpText(backupPrefix)}\\d{4}-\\d{2}-\\d{2}-\\d{6}(-\\d+)?$`)
  let queue: Promise<unknown> = Promise.resolve()
  let run: Run | null = null

  const readText = async (): Promise<string | null> => {
    try {
      return await readFile(file, 'utf8')
    } catch (error) {
      if (isMissing(error)) return null
      throw error
    }
  }

  const parse = async (text: string | null): Promise<AppState> => {
    if (text === null) return normalizeState(null)
    try {
      return normalizeState(JSON.parse(text))
    } catch {
      await copyFile(file, `${file}.corrupt-${Date.now()}`).catch(() => undefined)
      return normalizeState(null)
    }
  }

  const read = async (): Promise<AppState> => parse(await readText())

  // The next copy made at the same second takes a higher number, so it never looks older than the ones before it.
  const replacedName = async (stem: string): Promise<string> => {
    const taken = (await readdir(dir))
      .filter((entry) => entry === stem || entry.startsWith(`${stem}-`))
      .map((entry) => Number(entry.slice(stem.length + 1)) || 1)
    return taken.length === 0 ? stem : `${stem}-${Math.max(...taken) + 1}`
  }

  const keepNewest = async (copies: string[], kept: number): Promise<void> => {
    await Promise.all(copies.sort(byAge).slice(0, -kept).map((entry) => rm(join(dir, entry), { force: true })))
  }

  const copiesKept = async (): Promise<string[]> => (await readdir(dir)).filter((entry) => entry.startsWith(backupPrefix))

  const rotate = async (): Promise<void> => {
    const copies = await copiesKept()
    await keepNewest(copies.filter((entry) => replacedPattern.test(entry)), REPLACED_KEPT)
    await keepNewest(copies.filter((entry) => !replacedPattern.test(entry)), BACKUPS_KEPT)
  }

  // A clock that goes back, as when summer time ends, must not make a new copy look older than the ones kept: it
  // takes the latest name among them and the next number.
  const timedName = async (moment: Date): Promise<string> => {
    const stem = `${backupPrefix}${localDay(moment)}-${localTime(moment)}`
    const latest = (await readdir(dir)).filter((entry) => replacedPattern.test(entry)).sort(byAge).at(-1)
    const kept = latest?.slice(0, stem.length)
    return replacedName(kept && byAge(kept, stem) > 0 ? kept : stem)
  }

  // Copied with the replaced ones: the daily copies would not keep it apart from the one made before a first save.
  const backUpAside = async (moment: Date): Promise<void> => {
    await copyFile(file, join(dir, await timedName(moment)))
    await rotate()
  }

  const backUp = async (moment: Date, always: boolean): Promise<void> => {
    const daily = `${backupPrefix}${localDay(moment)}`
    const taken = await exists(join(dir, daily))
    if (taken && !always) return
    // What is replaced takes a timed name too when a later day has a copy, as after the clock went back: rotation
    // would count a daily copy for this day among the oldest and could drop it at once.
    const late = always && (await copiesKept()).some((entry) => !replacedPattern.test(entry) && byAge(entry, daily) > 0)
    await copyFile(file, join(dir, taken || late ? await timedName(moment) : daily))
    await rotate()
  }

  // The run this save carries on: its own page wrote everything saved since the revision it is based on.
  const runOf = (by: SaveBy | undefined, baseRev: number, rev: number): Run | null =>
    run && run.page === by?.page && run.last === rev && run.from <= baseRev && baseRev <= rev ? run : null

  // Each state a page sends holds all it sent before. So its newest save may go over its own earlier ones, whatever
  // became of them, and an older one that comes late has nothing to add.
  const persist = async (
    write: (file: Record<string, unknown> | null) => Content,
    baseRev: number,
    replacing: boolean,
    by?: SaveBy,
  ): Promise<SaveOutcome> => {
    const text = await readText()
    const raw = objectIn(text)
    // Part of it cannot be read, so what is written over it lacks that part.
    const damaged = raw !== null && !isWhole(raw)
    const current = await parse(text)
    const own = runOf(by, baseRev, current.rev)
    if (by && own && by.seq <= own.seq) return { ok: true, rev: current.rev, superseded: true }
    if (baseRev !== current.rev && !own) return { ok: false, reason: 'conflict' }
    const moment = now()
    const today = localDay(moment)
    // A copy brought from elsewhere takes a revision no open page can hold. Counting on from the file is not enough:
    // lost settings read as revision 1, so the count would pass again through revisions pages were already given.
    const rev = replacing ? Math.max(current.rev + 1, moment.getTime()) : current.rev + 1
    // The lineage names these settings through every write over them. Those written where there were none, or over a
    // part that could not be read, start another, which tells them apart from the ones lost.
    const lineage = text !== null && holdsSettings(text) && !damaged ? keptIn(text, 'lineage') : randomUUID()
    const { holds, fields } = write(raw)
    await mkdir(dir, { recursive: true })
    if (damaged) await backUpAside(moment)
    else if (text !== null && (replacing || keptIn(text, 'savedOn') !== today)) await backUp(moment, replacing)
    await writeAtomic(file, JSON.stringify({ ...fields, rev, savedOn: today, lineage, doji: { holds } }, null, 2))
    run = by ? { ...by, from: own ? own.from : baseRev, last: rev } : null
    return { ok: true, rev, lineage }
  }

  const queued = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work)
    queue = run.catch(() => undefined)
    return run
  }

  const keepCopy = (text: string): Promise<void> =>
    queued(async () => {
      await mkdir(dir, { recursive: true })
      await writeAtomic(join(dir, await timedName(now())), text)
      await rotate()
    })

  // The file as it stands, and when its settings changed, if it holds any.
  const onFile = async (): Promise<{ text: string | null; changedAt: number | null }> => {
    try {
      const { mtimeMs } = await stat(file)
      const text = await readFile(file, 'utf8')
      // The defaults read in place of unreadable settings must never pass for this computer's.
      return { text, changedAt: holdsSettings(text) ? mtimeMs : null }
    } catch (error) {
      if (isMissing(error)) return { text: null, changedAt: null }
      throw error
    }
  }

  const changedAt = async (): Promise<number | null> => (await onFile()).changedAt

  // A damaged file is written again at once, so that its new lineage says it is no longer what was last synced.
  const mended = async (): ReturnType<typeof onFile> => {
    const seen = await onFile()
    const raw = objectIn(seen.text)
    if (seen.changedAt === null || raw === null || isWhole(raw)) return seen
    const { rev } = await parse(seen.text)
    await persist((current) => brought(docOf(current), current), rev, true)
    return onFile()
  }

  const snapshot = () =>
    queued(async () => {
      const { text, changedAt } = await mended()
      const lineage = text === null || changedAt === null ? null : keptIn(text, 'lineage')
      return { state: await parse(text), doc: docOf(objectIn(text)), changedAt, lineage }
    })

  return {
    read,
    save: (state, baseRev, by) => queued(() => persist((file) => saved(state, file), baseRev, false, by)),
    replace: (doc, baseRev) => queued(() => persist((file) => brought(doc, file), baseRev, true)),
    keepCopy,
    changedAt,
    snapshot,
  }
}
