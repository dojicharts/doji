import type { AppState } from '../../shared/types'

// `unreadable`: nothing is saved while doji cannot read its settings.
export type SaveResult = { kind: 'saved'; rev: number } | { kind: 'conflict' } | { kind: 'failed'; unreadable?: true }

// The page a save comes from, and which of that page's sends it is.
export type SaveLink = { page: string; seq: number }

export type StateSync = {
  loaded: (state: AppState) => void
  changed: (state: AppState) => void
  flush: () => void
  hasUnsaved: () => boolean
  rev: () => number
  dispose: () => void
}

type SyncDeps = {
  put: (state: AppState, keepalive: boolean, bases: AppState[], link: SaveLink) => Promise<SaveResult>
  onSaved: () => void
  onConflict: () => void
  onFailed: (unreadable: boolean) => void
  setTimer: (run: () => void, ms: number) => unknown
  clearTimer: (timer: unknown) => void
  delayMs: number
  retryMs: number
}

type Sent = { state: AppState; seq: number }

export const createStateSync = (deps: SyncDeps): StateSync => {
  const page = Math.random().toString(36).slice(2)
  let sends = 0
  let rev = 1
  let generation = 0
  let pending: AppState | null = null
  // What the server may hold: the latest state known to be written, and those sent since that may have been.
  let saved: Sent | null = null
  let unconfirmed: Sent[] = []
  let inFlight: Sent | null = null
  let timer: unknown = null

  const cancelTimer = (): void => {
    if (timer !== null) deps.clearTimer(timer)
    timer = null
  }

  const schedule = (ms: number): void => {
    cancelTimer()
    timer = deps.setTimer(() => {
      timer = null
      send(false)
    }, ms)
  }

  // Answers may come in any order: neither the revision nor the state known to be written ever goes back.
  const written = (sent: Sent, writtenRev: number): void => {
    unconfirmed = unconfirmed.filter((other) => other.seq > sent.seq)
    rev = Math.max(rev, writtenRev)
    if (!saved || sent.seq > saved.seq) saved = sent
  }

  const settle = (sent: AppState, result: SaveResult): void => {
    if (result.kind === 'conflict') {
      pending = null
      deps.onConflict()
      return
    }
    if (result.kind === 'failed') {
      deps.onFailed(result.unreadable === true)
      schedule(deps.retryMs)
      return
    }
    if (pending !== sent) {
      schedule(deps.delayMs)
      return
    }
    pending = null
    deps.onSaved()
  }

  const send = (keepalive: boolean): void => {
    const state = pending
    // One save at a time, except as the page is left: the newest change then goes at once.
    if (!state || (inFlight && (!keepalive || state === inFlight.state))) return
    const sentGeneration = generation
    sends += 1
    const sent = { state, seq: sends }
    const bases = [...(saved ? [saved] : []), ...unconfirmed].map((base) => base.state)
    unconfirmed = [...unconfirmed.filter((other) => other.state !== state), sent]
    inFlight = sent
    deps.put({ ...state, rev }, keepalive, bases, { page, seq: sent.seq }).then((result) => {
      if (sentGeneration !== generation) return
      if (result.kind === 'saved') written(sent, result.rev)
      // Only the newest save says how things stand: the one it overtook may have been refused for being older.
      if (inFlight !== sent) return
      inFlight = null
      settle(state, result)
    })
  }

  const loaded = (state: AppState): void => {
    cancelTimer()
    generation += 1
    rev = state.rev
    saved = { state, seq: sends }
    unconfirmed = []
    pending = null
    inFlight = null
  }

  const changed = (state: AppState): void => {
    pending = state
    schedule(deps.delayMs)
  }

  const flush = (): void => {
    if (!pending) return
    cancelTimer()
    send(true)
  }

  return {
    loaded,
    changed,
    flush,
    hasUnsaved: () => pending !== null || inFlight !== null,
    rev: () => rev,
    dispose: cancelTimer,
  }
}
