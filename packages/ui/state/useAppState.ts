import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AppState, StateProblem } from '../../shared/types'
import { type DojiClient, googleReloadNotice, isApiError } from '../api/client'
import { useDoji } from '../api/DojiContext'
import type { Message } from '../i18n/message'
import { type Action, appReducer } from './appReducer'
import { type SaveLink, type SaveResult, createStateSync } from './stateSync'

// Unsaved: the notice is about a change that was not saved. `drive` is the change of Google Drive it is about.
type Notice = { message: Message; unsaved: boolean; drive?: number }

type Reason = { message: Message; rev: number }

// Settings reloaded because Google Drive changed them: `refused` when a change made here was lost to it, and `live` when
// it happened in a page already open. `seq` tells one report from the next.
export type DriveReload = { rev: number; refused: boolean; live: boolean; seq: number }

type StateApi = {
  getState: () => Promise<AppState>
  putState: (state: AppState, keepalive?: boolean, bases?: AppState[], link?: SaveLink) => Promise<SaveResult>
  repairState: DojiClient['repairState']
  whyReloaded?: (rev: number, since: number, refused: boolean) => Promise<Reason | null>
}

const SAVE_DELAY_MS = 300
const CHECK_MS = 5000
const RETRY_DELAY_MS = 5000
const SAVE_FAILED: Notice = { message: { key: 'notice.saveFailed' }, unsaved: true }
// Told in an open page, which stays usable. Not worded as something to reload: that would lose what is unsaved.
const UNREADABLE: Notice = { message: { key: 'notice.unreadable' }, unsaved: true }
// Told when a save is refused, which reloads the settings.
const RELOADED: Notice = { message: { key: 'notice.reloaded' }, unsaved: true }
const SEEN_REV_KEY = 'doji.seenRev'

// The last revision this browser showed, so that on opening it can tell what changed while it was not looking.
const lastSeenRev = (): number | null => {
  try {
    const rev = Number(localStorage.getItem(SEEN_REV_KEY))
    return Number.isInteger(rev) && rev >= 1 ? rev : null
  } catch {
    return null
  }
}

const rememberSeenRev = (rev: number): void => {
  try {
    localStorage.setItem(SEEN_REV_KEY, String(rev))
  } catch {
    return
  }
}

// What doji says it cannot read of its settings, when that is why it refused.
const problemOf = (error: unknown): StateProblem | null => (isApiError(error) ? (error.problem ?? null) : null)

// With nothing seen before, or revisions that started again, only the settings on screen themselves can be news.
const unseenSince = (seen: number | null, rev: number): number => (seen !== null && seen <= rev ? seen : rev - 1)

export const useAppState = (api?: StateApi) => {
  const doji = useDoji()
  const fromClient = useMemo<StateApi>(
    () => ({
      getState: doji.getState,
      putState: doji.putState,
      repairState: doji.repairState,
      whyReloaded: (rev, since, refused) => googleReloadNotice(doji.google, rev, since, refused),
    }),
    [doji],
  )
  const usedApi = api ?? fromClient
  const [state, setState] = useState<AppState | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [problem, setProblem] = useState<StateProblem | null>(null)
  const [repairing, setRepairing] = useState(false)
  const [repairFailed, setRepairFailed] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [driveReload, setDriveReload] = useState<DriveReload | null>(null)
  const [replaced, setReplaced] = useState(0)
  const apiRef = useRef(usedApi)
  const baselineRef = useRef<AppState | null>(null)
  const loadedRef = useRef(new WeakSet<AppState>())

  const [tools] = useState(() => {
    // Read once: a second load while the app is still opening must not count the first as already seen.
    const seenBefore = lastSeenRev()
    // Every reload and every outcome of a save puts an explanation still on its way out of date.
    let latest = 0
    // Reloads up to this one have nothing left to tell that only informs.
    let hushed = 0
    // What keeps doji from opening, while it does.
    let blocked: StateProblem | null = null
    const block = (found: StateProblem | null): void => {
      // A going on that failed says nothing about another problem.
      if (found?.id !== blocked?.id) setRepairFailed(false)
      blocked = found
      setProblem(found)
    }
    const apply = (loaded: AppState, message: Notice | null): void => {
      baselineRef.current = loaded
      loadedRef.current.add(loaded)
      sync.loaded(loaded)
      setState(loaded)
      setNotice(message)
      setLoadFailed(false)
      block(null)
      setReplaced((count) => count + 1)
      rememberSeenRev(loaded.rev)
      latest += 1
    }
    const report = (message: Notice | null): void => {
      latest += 1
      setNotice(message)
    }
    let reports = 0
    const explain = (loaded: AppState, seen: number | null, refused: boolean, live: boolean): void => {
      const asked = latest
      apiRef.current
        .whyReloaded?.(loaded.rev, unseenSince(seen, loaded.rev), refused)
        .then((reason) => {
          if (!reason) return
          // That Drive changed the settings is still news when the notice about it is out of date.
          reports += 1
          setDriveReload({ rev: reason.rev, refused, live, seq: reports })
          if (latest === asked && (refused || asked > hushed)) setNotice({ message: reason.message, unsaved: refused, drive: reason.rev })
        })
        .catch(() => undefined)
    }
    const reload = (): void => {
      apiRef.current
        .getState()
        .then((loaded) => {
          const seen = sync.rev()
          apply(loaded, RELOADED)
          explain(loaded, seen, true, true)
        })
        .catch((error: unknown) => setNotice(problemOf(error) ? UNREADABLE : SAVE_FAILED))
    }
    const sync = createStateSync({
      put: (sent, keepalive, bases, link) => apiRef.current.putState(sent, keepalive, bases, link),
      onSaved: () => report(null),
      onConflict: reload,
      onFailed: (unreadable) => report(unreadable ? UNREADABLE : SAVE_FAILED),
      setTimer: (run, ms) => setTimeout(run, ms),
      clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
      delayMs: SAVE_DELAY_MS,
      retryMs: RETRY_DELAY_MS,
    })
    const open = (loaded: AppState): void => {
      apply(loaded, null)
      explain(loaded, seenBefore, false, false)
    }
    const load = (): void => {
      apiRef.current
        .getState()
        .then(open)
        .catch((error: unknown) => {
          const found = problemOf(error)
          if (found) block(found)
          else setLoadFailed(true)
        })
    }
    // Looks again while doji cannot open. An answer that comes once it has opened is dropped, and one that never comes
    // leaves the screen as it is.
    const lookAgain = async (): Promise<void> => {
      if (!blocked) return
      await apiRef.current.getState().then(
        (loaded) => {
          if (blocked) open(loaded)
        },
        (error: unknown) => {
          const found = problemOf(error)
          if (blocked && found) block(found)
        },
      )
    }
    let going = false
    const repair = async (): Promise<void> => {
      const asked = blocked
      if (!asked || going) return
      going = true
      setRepairing(true)
      setRepairFailed(false)
      try {
        await apiRef.current.repairState(asked.id)
        await lookAgain()
      } catch (error) {
        // The settings are no longer what was shown: this shows what they are now.
        if (isApiError(error) && error.code === 'conflict') await lookAgain()
        else setRepairFailed(true)
      } finally {
        going = false
        setRepairing(false)
      }
    }
    const refreshIfChanged = (): void => {
      if (document.visibilityState !== 'visible' || baselineRef.current === null || sync.hasUnsaved()) return
      const asked = sync.rev()
      apiRef.current
        .getState()
        .then((fresh) => {
          setNotice((current) => (current === UNREADABLE ? null : current))
          const seen = sync.rev()
          // An answer with less than was seen on asking is not a late one: the revisions started again.
          const restarted = seen === asked && fresh.rev < asked
          if ((fresh.rev <= seen && !restarted) || sync.hasUnsaved()) return
          apply(fresh, null)
          explain(fresh, seen, false, true)
        })
        .catch((error: unknown) => {
          if (problemOf(error)) report(UNREADABLE)
        })
    }
    const look = (): void => {
      refreshIfChanged()
      if (document.visibilityState === 'visible') lookAgain().catch(() => undefined)
    }
    // Puts aside what only informs: a notice on screen, or one still on its way. `seen`: the person has seen what Google
    // Drive did, so its notice goes too even when a change was lost to it, which nothing will try again.
    const dismissNews = (seen = false): void => {
      hushed = latest
      setNotice((current) => (current?.unsaved && !(seen && current.drive !== undefined) ? current : null))
    }
    return { sync, load, repair, look, refreshIfChanged, dismissNews }
  })

  useEffect(() => {
    apiRef.current = usedApi
  }, [usedApi])

  useEffect(() => {
    tools.load()
    window.addEventListener('pagehide', tools.sync.flush)
    document.addEventListener('visibilitychange', tools.look)
    const check = setInterval(tools.look, CHECK_MS)
    return () => {
      clearInterval(check)
      window.removeEventListener('pagehide', tools.sync.flush)
      document.removeEventListener('visibilitychange', tools.look)
      tools.sync.dispose()
    }
  }, [tools])

  useEffect(() => {
    if (state && !loadedRef.current.has(state)) tools.sync.changed(state)
  }, [tools, state])

  const dispatch = useCallback((action: Action) => {
    setState((current) => (current ? appReducer(current, action) : current))
  }, [])

  const retry = useCallback(() => {
    setLoadFailed(false)
    tools.load()
  }, [tools])

  return {
    state,
    dispatch,
    loadFailed,
    problem,
    repair: tools.repair,
    repairing,
    repairFailed,
    notice: notice?.message ?? null,
    unsaved: notice?.unsaved ?? false,
    noticeFromDrive: notice?.drive !== undefined,
    driveReload,
    retry,
    replaced,
    refresh: tools.refreshIfChanged,
    saveNow: tools.sync.saveNow,
    dismissNews: tools.dismissNews,
  }
}
