import { keepingReceipts, withoutReceipts } from '../shared/alertHistory'
import { mergeOver } from '../shared/mergeState'
import { holdsLists, normalizeState } from '../shared/normalizeState'
import { STATE_FORMAT, type StateDoc, completeFields, docOf, holdsOf, knownOf, sameContent, unknownOf, unreadFields } from '../shared/stateDoc'
import { isRecord } from '../shared/stateShape'
import type { AlertEvent, AppState, StateProblem } from '../shared/types'
import { md5Hex } from './hash'
import type { Files } from './ports'
import { newId } from './random'

// A superseded save wrote nothing: the same page had already written a newer one. A quiet one brought nothing but
// receipts of alerts, and left the revision. The lineage is that of the file written.
export type SaveOutcome =
  | { ok: true; rev: number; lineage?: string; superseded?: true; quiet?: true }
  | { ok: false; reason: 'conflict' }

// The page a save comes from, and which of that page's sends it is.
export type SaveBy = { page: string; seq: number }

// The file is not read as settings, and is left as it is. `readable` is what can be read of it, when it has watchlists.
export type UnreadableState = Error & { problem: StateProblem; readable: AppState | null }

const UNREADABLE_NAME = 'UnreadableState'

export const unreadableState = (problem: StateProblem, readable: AppState | null): UnreadableState =>
  Object.assign(new Error('unreadable_state'), { problem, readable, name: UNREADABLE_NAME })

export const isUnreadableState = (error: unknown): error is UnreadableState => error instanceof Error && error.name === UNREADABLE_NAME

// Reading and writing reject with an UnreadableState over a file that cannot be read.
export type StateStore = {
  read: () => Promise<AppState>
  save: (state: AppState, baseRev: number, by?: SaveBy) => Promise<SaveOutcome>
}

export type LocalStateFile = StateStore & {
  // Writes settings brought from elsewhere over these, which are copied first. Also over a file with nothing that can
  // be read, but not over one that can be read in part. With the id of a lost file, only over that one.
  replace: (doc: StateDoc, baseRev: number, lostId?: string) => Promise<SaveOutcome>
  // Writes down that Telegram took an alert, on the record picked. Nothing else changes, nor the revision: open pages
  // go on as they were, and what they save keeps the receipt. False when nothing was written.
  receipt: (pick: (history: AlertEvent[]) => AlertEvent | undefined) => Promise<boolean>
  // Keeps settings from elsewhere, as they came, among the copies of what was replaced.
  keepCopy: (text: string) => Promise<void>
  // Null when there is no file, or none that can be read as settings.
  changedAt: () => Promise<number | null>
  // The settings, as read and as the file states them, the time they changed and their lineage as they stand together,
  // with no save in between. Time and lineage are null while there are no settings. `lost` says that there is a file,
  // with nothing in it that can be read, and `lostId` which.
  snapshot: () => Promise<{
    state: AppState
    doc: StateDoc
    changedAt: number | null
    lineage: string | null
    lost: boolean
    lostId?: string
  }>
  // Goes on without what cannot be read, as the person who was shown that problem asked: the file is copied aside, and
  // then written again with what can be read, under another lineage, or removed when that is nothing. False when the
  // file has another problem by now, which they have not seen.
  repair: (id: string) => Promise<boolean>
}

// The saves a page has written in a row, with nobody else's in between: the revision the first was based on, and the
// number and revision of the latest.
type Run = SaveBy & { from: number; last: number }

const BACKUPS_KEPT = 7
const REPLACED_KEPT = 10

const twoDigits = (value: number): string => String(value).padStart(2, '0')

const localDay = (date: Date): string =>
  `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`

const localTime = (date: Date): string => [date.getHours(), date.getMinutes(), date.getSeconds()].map(twoDigits).join('')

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

// What a file's text says, with the defaults wherever it says nothing.
const stateIn = (text: string | null): AppState => {
  try {
    return normalizeState(text === null ? null : JSON.parse(text))
  } catch {
    return normalizeState(null)
  }
}

// Null for a file that can be read in full.
const problemIn = (text: string): StateProblem | null => {
  // Only made for a file with a problem: every read comes through here.
  const found = (kind: StateProblem['kind'], parts: string[] = []): StateProblem => ({ id: md5Hex(text), kind, parts })
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return found('json')
  }
  if (!holdsLists(raw)) return found('lists')
  const parts = unreadFields(raw)
  return parts.length > 0 ? found('parts', parts) : null
}

const refusal = (problem: StateProblem, text: string): UnreadableState =>
  unreadableState(problem, problem.kind === 'parts' ? stateIn(text) : null)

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

const unreceipted = ({ holds, fields }: StateDoc): StateDoc => ({
  holds,
  fields: 'alertHistory' in fields ? { ...fields, alertHistory: withoutReceipts(fields.alertHistory) } : fields,
})

// Whether two files hold the same settings but for the receipts of their alerts, of which there is one at least.
const differInReceiptsAlone = (a: object, b: object): boolean => {
  const [one, other] = [docOf(a), docOf(b)]
  const [bare, otherBare] = [unreceipted(one), unreceipted(other)]
  return sameContent(bare, otherBare) && !(sameContent(one, bare) && sameContent(other, otherBare))
}

// A text the file keeps beside the state, empty when it has none.
const keptIn = (text: string, field: 'savedOn' | 'lineage'): string => {
  try {
    const value = (JSON.parse(text) as Record<string, unknown> | null)?.[field]
    return typeof value === 'string' ? value : ''
  } catch {
    return ''
  }
}

// The file and the copies of it sit at the top of the files given.
export const createStateStore = (files: Files, now: () => Date, file = 'state.json'): LocalStateFile => {
  const backupPrefix = `${file}.bak-`
  const replacedPattern = new RegExp(`^${asRegExpText(backupPrefix)}\\d{4}-\\d{2}-\\d{2}-\\d{6}(-\\d+)?$`)
  let queue: Promise<unknown> = Promise.resolve()
  let run: Run | null = null
  // The revision of the defaults after a start over, while no file has been written since. Counting from 1 again would
  // pass through revisions pages were already given, which would then take the defaults for old news, or save over them.
  let startedOver: number | null = null

  const stateOf = (text: string | null): AppState =>
    text === null && startedOver !== null ? { ...stateIn(null), rev: startedOver } : stateIn(text)

  const readText = (): Promise<string | null> => files.readText(file)

  const exists = (name: string): Promise<boolean> =>
    files.changedAt(name).then(
      (at) => at !== null,
      () => false,
    )

  const read = async (): Promise<AppState> => {
    const text = await readText()
    const problem = text === null ? null : problemIn(text)
    if (text !== null && problem) throw refusal(problem, text)
    return stateOf(text)
  }

  // The next copy made at the same second takes a higher number, so it never looks older than the ones before it.
  const replacedName = async (stem: string): Promise<string> => {
    const taken = (await files.list(''))
      .filter((entry) => entry === stem || entry.startsWith(`${stem}-`))
      .map((entry) => Number(entry.slice(stem.length + 1)) || 1)
    return taken.length === 0 ? stem : `${stem}-${Math.max(...taken) + 1}`
  }

  const keepNewest = async (copies: string[], kept: number): Promise<void> => {
    await Promise.all(copies.sort(byAge).slice(0, -kept).map((entry) => files.remove(entry)))
  }

  const copiesKept = async (): Promise<string[]> => (await files.list('')).filter((entry) => entry.startsWith(backupPrefix))

  const rotate = async (): Promise<void> => {
    const copies = await copiesKept()
    await keepNewest(copies.filter((entry) => replacedPattern.test(entry)), REPLACED_KEPT)
    await keepNewest(copies.filter((entry) => !replacedPattern.test(entry)), BACKUPS_KEPT)
  }

  // A clock that goes back, as when summer time ends, must not make a new copy look older than the ones kept: it
  // takes the latest name among them and the next number.
  const timedName = async (moment: Date): Promise<string> => {
    const stem = `${backupPrefix}${localDay(moment)}-${localTime(moment)}`
    const latest = (await files.list('')).filter((entry) => replacedPattern.test(entry)).sort(byAge).at(-1)
    const kept = latest?.slice(0, stem.length)
    return replacedName(kept && byAge(kept, stem) > 0 ? kept : stem)
  }

  // Copied with the replaced ones: the daily copies would not keep it apart from the one made before a first save.
  const backUpAside = async (moment: Date): Promise<void> => {
    await files.copy(file, await timedName(moment))
    await rotate()
  }

  const backUp = async (moment: Date, always: boolean): Promise<void> => {
    const daily = `${backupPrefix}${localDay(moment)}`
    const taken = await exists(daily)
    if (taken && !always) return
    // What is replaced takes a timed name too when a later day has a copy, as after the clock went back: rotation
    // would count a daily copy for this day among the oldest and could drop it at once.
    const late = always && (await copiesKept()).some((entry) => !replacedPattern.test(entry) && byAge(entry, daily) > 0)
    await files.copy(file, taken || late ? await timedName(moment) : daily)
    await rotate()
  }

  // The run this save carries on: its own page wrote everything saved since the revision it is based on.
  const runOf = (by: SaveBy | undefined, baseRev: number, rev: number): Run | null =>
    run && run.page === by?.page && run.last === rev && run.from <= baseRev && baseRev <= rev ? run : null

  // Each state a page sends holds all it sent before. So its newest save may go over its own earlier ones, whatever
  // became of them, and an older one that comes late has nothing to add.
  // `writesOver` says over which problems of the file this write may go: whatever cannot be read of it is not in what
  // is written. With `only`, it writes over the file with that problem and no other.
  const persist = async (
    write: (file: Record<string, unknown> | null) => Content,
    baseRev: number,
    replacing: boolean,
    writesOver: (problem: StateProblem) => boolean,
    { by, only }: { by?: SaveBy; only?: string } = {},
  ): Promise<SaveOutcome> => {
    const text = await readText()
    const problem = text === null ? null : problemIn(text)
    if (only !== undefined && problem?.id !== only) return { ok: false, reason: 'conflict' }
    if (text !== null && problem && !writesOver(problem)) throw refusal(problem, text)
    const raw = objectIn(text)
    const current = stateOf(text)
    const own = runOf(by, baseRev, current.rev)
    if (by && own && by.seq <= own.seq) return { ok: true, rev: current.rev, superseded: true }
    if (baseRev !== current.rev && !own) return { ok: false, reason: 'conflict' }
    const moment = now()
    const today = localDay(moment)
    const { holds, fields: content } = write(raw)
    const history = keepingReceipts(content.alertHistory, current.alertHistory)
    const fields = history === content.alertHistory ? content : { ...content, alertHistory: history }
    // What is brought from elsewhere may differ from what is here in receipts alone, which no page shows.
    const quiet = replacing && text !== null && !problem && differInReceiptsAlone(raw ?? {}, { ...fields, doji: { holds } })
    // A copy brought from elsewhere takes a revision no open page can hold. Counting on from the file is not enough:
    // lost settings read as revision 1, so the count would pass again through revisions pages were already given.
    const rev = quiet ? current.rev : replacing ? Math.max(current.rev + 1, moment.getTime()) : current.rev + 1
    // The lineage names these settings through every write over them. Those written where there were none, or over a
    // part that could not be read, start another, which tells them apart from the ones lost.
    const lineage = text !== null && !problem ? keptIn(text, 'lineage') : newId()
    if (problem) await backUpAside(moment)
    else if (!quiet && text !== null && (replacing || keptIn(text, 'savedOn') !== today)) await backUp(moment, replacing)
    // The day stays that of the last change, so that the first one of another day still gets its copy.
    const savedOn = quiet ? keptIn(text ?? '', 'savedOn') : today
    const written = JSON.stringify({ ...fields, rev, savedOn, lineage, doji: { holds } }, null, 2)
    await files.write(file, written, { flushed: true })
    startedOver = null
    if (!quiet) run = by ? { ...by, from: own ? own.from : baseRev, last: rev } : null
    return { ok: true, rev, lineage, ...(quiet ? { quiet } : {}) }
  }

  const queued = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work)
    queue = run.catch(() => undefined)
    return run
  }

  const receipt: LocalStateFile['receipt'] = (pick) =>
    queued(async () => {
      const text = await readText()
      const raw = objectIn(text)
      if (text === null || !raw || problemIn(text)) return false
      const record = pick(stateOf(text).alertHistory)
      if (!record || record.told) return false
      const alertHistory = keepingReceipts(raw.alertHistory, [{ ...record, told: true }])
      await files.write(file, JSON.stringify({ ...raw, alertHistory }, null, 2), { flushed: true })
      return true
    })

  const keepCopy = (text: string): Promise<void> =>
    queued(async () => {
      await files.write(await timedName(now()), text, { flushed: true })
      await rotate()
    })

  // The file as it stands, and when its settings changed, if it holds any.
  const onFile = async (): Promise<{ text: string | null; changedAt: number | null }> => {
    const written = await files.changedAt(file)
    const text = written === null ? null : await readText()
    // The defaults read in place of unreadable settings must never pass for this computer's.
    return { text, changedAt: text !== null && holdsSettings(text) ? written : null }
  }

  const changedAt = async (): Promise<number | null> => (await onFile()).changedAt

  const snapshot = () =>
    queued(async () => {
      const { text, changedAt } = await onFile()
      const problem = text === null ? null : problemIn(text)
      if (text !== null && problem?.kind === 'parts') throw refusal(problem, text)
      const lineage = text === null || changedAt === null ? null : keptIn(text, 'lineage')
      const lost = problem ? { lost: true, lostId: problem.id } : { lost: false }
      return { state: stateOf(text), doc: docOf(objectIn(text)), changedAt, lineage, ...lost }
    })

  const repair = (id: string): Promise<boolean> =>
    queued(async () => {
      const text = await readText()
      const problem = text === null ? null : problemIn(text)
      if (text === null || !problem) return true
      if (problem.id !== id) return false
      if (problem.kind === 'parts') {
        const asked = (now: StateProblem) => now.id === id
        await persist((raw) => brought(docOf(raw), raw), stateIn(text).rev, true, asked)
      } else {
        const moment = now()
        await backUpAside(moment)
        // From here on this is a computer without settings, whose defaults go nowhere.
        await files.remove(file)
        startedOver = Math.max(stateIn(text).rev + 1, moment.getTime())
        run = null
      }
      return true
    })

  return {
    read,
    save: (state, baseRev, by) => queued(() => persist((file) => saved(state, file), baseRev, false, () => false, { by })),
    replace: (doc, baseRev, lostId) =>
      queued(() =>
        persist((file) => brought(doc, file), baseRev, true, (problem) => problem.kind !== 'parts', { only: lostId }),
      ),
    receipt,
    keepCopy,
    changedAt,
    snapshot,
    repair,
  }
}
