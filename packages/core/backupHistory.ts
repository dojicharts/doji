import { addDays } from '../shared/dates'
import type { History } from '../shared/types'
import { TAIL_DAYS, continuesHistory, mergeHistory } from './historyCache'
import type { HistorySource } from './provider/backupSource'
import { isProviderError } from './provider/yahoo'

export type BackupHistory = {
  serve: (symbol: string, primary: () => Promise<History>) => Promise<History>
  // Drops what the sources have said, so that a new key is tried at once.
  forget: () => void
  failing: () => boolean
}

type Kept = { until: number; history: History | null }

const FAILURES_BEFORE_BACKUP = 3

// Recent bars only help over a saved history when they carry it further and agree with how it ends. Older bars do not
// matter: none of them is used, and a source that does not adjust for splits differs there after one.
const joined = (saved: History, recent: History): History | null => {
  const last = saved.bars.at(-1)
  if (!last) return recent
  const from = (day: string): History => ({ ...recent, bars: recent.bars.filter((bar) => bar.time >= day) })
  if (!recent.bars.some((bar) => bar.time > last.time) || !continuesHistory(saved, from(addDays(last.time, -TAIL_DAYS)))) return null
  const tail = from(last.time)
  const merged = mergeHistory(saved, tail)
  const firstRecent = merged.bars[merged.bars.length - tail.bars.length]?.time
  const keepsSaved = merged.bars.length > tail.bars.length
  return {
    ...merged,
    info: saved.info,
    ...(saved.timezone === undefined ? {} : { timezone: saved.timezone }),
    source: recent.source,
    ...(keepsSaved && firstRecent ? { sourceFrom: firstRecent } : {}),
  }
}

// A backup brings no splits or dividends: the saved ones are kept, for the lines drawn before them and for the marks.
const overSaved = (depth: HistorySource['depth'], backup: History, saved: History | null): History | null => {
  if (!saved) return backup
  if (depth === 'recent') return joined(saved, backup)
  return { ...backup, splits: saved.splits, ...(saved.dividends ? { dividends: saved.dividends } : {}) }
}

const pricedOnLastDay = (history: History): History => {
  const last = history.bars.at(-1)
  return last ? { ...history, pricedAt: last.time } : history
}

export const createBackupHistory = (deps: { sources: HistorySource[]; now: () => Date }): BackupHistory => {
  const kept = new Map<string, Kept>()
  const pending = new Map<string, Promise<History | null>>()
  let failures = 0

  const ask = async (source: HistorySource, symbol: string): Promise<History | null> => {
    // Before what is kept: a source whose key was removed is out at once.
    if (!(await source.ready())) return null
    const key = `${source.name}|${symbol.toUpperCase()}`
    const known = kept.get(key)
    const now = deps.now().getTime()
    if (known && now < known.until) return known.history
    const asked = pending.get(key)
    if (asked) return asked
    // An answer on its way when everything was forgotten is not kept.
    const keep = (history: History | null, ms: number): void => {
      if (pending.get(key) === request) kept.set(key, { until: now + ms, history })
    }
    const request: Promise<History | null> = source
      .history(symbol)
      .then((history) => {
        const found = history.bars.length > 0 ? history : null
        keep(found, found ? source.keepMs : source.retryMs)
        return found
      })
      .catch((error: unknown) => {
        const kind = isProviderError(error) ? error.kind : null
        // Rate limited means the source was not, or cannot yet be, asked: it holds itself back.
        if (kind !== 'rate_limited') keep(null, kind === 'not_found' ? source.keepMs : source.retryMs)
        return null
      })
      .finally(() => {
        if (pending.get(key) === request) pending.delete(key)
      })
    pending.set(key, request)
    return request
  }

  const fromBackups = async (symbol: string, saved: History | null): Promise<History | null> => {
    for (const source of deps.sources) {
      const backup = await ask(source, symbol)
      const answer = backup ? overSaved(source.depth, backup, saved) : null
      if (answer) return pricedOnLastDay(answer)
    }
    return null
  }

  const serve = async (symbol: string, primary: () => Promise<History>): Promise<History> => {
    let answer: History | null = null
    let failure: unknown = null
    try {
      answer = await primary()
    } catch (error) {
      failure = error
    }
    if (answer && !answer.stale) {
      failures = 0
      return answer
    }
    if (failure && isProviderError(failure) && failure.kind === 'not_found') throw failure
    failures += 1
    const backup = failures >= FAILURES_BEFORE_BACKUP ? await fromBackups(symbol, answer) : null
    if (backup) return backup
    if (answer) return answer
    throw failure
  }

  const forget = (): void => {
    kept.clear()
    pending.clear()
  }

  const failing = (): boolean => failures >= FAILURES_BEFORE_BACKUP

  return { serve, forget, failing }
}
