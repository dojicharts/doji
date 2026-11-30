import { expect, test } from 'vitest'
import { type AppState, DEFAULT_STATE } from '../../shared/types'
import { type SaveLink, type SaveResult, createStateSync } from './stateSync'

type Timer = { run: () => void; ms: number; cancelled: boolean }

type Put = { state: AppState; keepalive: boolean; bases: AppState[]; link: SaveLink; resolve: (result: SaveResult) => void }

const state = (symbol: string, rev = 4): AppState => ({ ...DEFAULT_STATE, symbol, rev })

const makeSync = () => {
  const timers: Timer[] = []
  const puts: Put[] = []
  const events: string[] = []
  const sync = createStateSync({
    put: (sent, keepalive, bases, link) =>
      new Promise<SaveResult>((resolve) => puts.push({ state: sent, keepalive, bases, link, resolve })),
    onSaved: () => events.push('saved'),
    onConflict: () => events.push('conflict'),
    onFailed: (unreadable) => events.push(unreadable ? 'unreadable' : 'failed'),
    setTimer: (run, ms) => {
      const timer = { run, ms, cancelled: false }
      timers.push(timer)
      return timer
    },
    clearTimer: (timer) => {
      ;(timer as Timer).cancelled = true
    },
    delayMs: 300,
    retryMs: 5000,
  })
  const pendingTimer = () => timers.filter((timer) => !timer.cancelled).at(-1)
  const fire = () => {
    const timer = pendingTimer()
    if (!timer) return
    timer.cancelled = true
    timer.run()
  }
  const answer = async (index: number, result: SaveResult) => {
    puts[index].resolve(result)
    await new Promise((done) => setTimeout(done, 0))
  }
  return { sync, timers, puts, events, fire, answer, pendingTimer }
}

test('Should save a change after the pause with the revision that was loaded', async () => {
  const { sync, puts, events, fire, answer, pendingTimer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  expect(pendingTimer()?.ms).toBe(300)
  expect(puts).toHaveLength(0)
  fire()
  expect(puts[0].state.symbol).toBe('KO')
  expect(puts[0].state.rev).toBe(4)
  expect(puts[0].keepalive).toBe(false)
  expect(sync.hasUnsaved()).toBe(true)
  await answer(0, { kind: 'saved', rev: 5 })
  expect(events).toEqual(['saved'])
  expect(sync.hasUnsaved()).toBe(false)
  expect(sync.rev()).toBe(5)
})

test('Should send only the latest of several quick changes', () => {
  const { sync, puts, fire } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  sync.changed(state('MSFT'))
  fire()
  fire()
  expect(puts.map((put) => put.state.symbol)).toEqual(['MSFT'])
})

test('Should wait for the save in flight and then send what changed meanwhile with the new revision', async () => {
  const { sync, puts, events, fire, answer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  fire()
  sync.changed(state('MSFT'))
  fire()
  expect(puts).toHaveLength(1)
  await answer(0, { kind: 'saved', rev: 5 })
  expect(events).toEqual([])
  fire()
  expect(puts[1].state.symbol).toBe('MSFT')
  expect(puts[1].state.rev).toBe(5)
  await answer(1, { kind: 'saved', rev: 6 })
  expect(events).toEqual(['saved'])
  expect(sync.rev()).toBe(6)
})

test('Should report a conflict and drop the change that lost', async () => {
  const { sync, puts, events, fire, answer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  fire()
  await answer(0, { kind: 'conflict' })
  expect(events).toEqual(['conflict'])
  expect(sync.hasUnsaved()).toBe(false)
  fire()
  expect(puts).toHaveLength(1)
})

test('Should report a failure and retry the same change later', async () => {
  const { sync, puts, events, fire, answer, pendingTimer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  fire()
  await answer(0, { kind: 'failed' })
  expect(events).toEqual(['failed'])
  expect(sync.hasUnsaved()).toBe(true)
  expect(pendingTimer()?.ms).toBe(5000)
  fire()
  expect(puts[1].state.symbol).toBe('KO')
  await answer(1, { kind: 'saved', rev: 5 })
  expect(events).toEqual(['failed', 'saved'])
})

test('Should send an unsaved change at once when asked to flush', () => {
  const { sync, puts, fire } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  sync.flush()
  expect(puts).toHaveLength(1)
  expect(puts[0].keepalive).toBe(true)
  fire()
  expect(puts).toHaveLength(1)
})

test('Should send nothing when nothing changed', () => {
  const { sync, puts, fire } = makeSync()
  sync.loaded(state('AAPL'))
  sync.flush()
  fire()
  expect(puts).toHaveLength(0)
  expect(sync.hasUnsaved()).toBe(false)
})

test('Should forget a pending change when a fresh state is loaded', () => {
  const { sync, puts, fire } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  sync.loaded(state('MSFT', 9))
  fire()
  expect(puts).toHaveLength(0)
  expect(sync.hasUnsaved()).toBe(false)
  expect(sync.rev()).toBe(9)
})

test('Should ignore the answer to a save that a reload overtook', async () => {
  const { sync, events, fire, answer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  fire()
  sync.loaded(state('MSFT', 9))
  await answer(0, { kind: 'saved', rev: 5 })
  expect(events).toEqual([])
  expect(sync.rev()).toBe(9)
})

test('Should stop its timer when disposed', () => {
  const { sync, puts, fire } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  sync.dispose()
  fire()
  expect(puts).toHaveLength(0)
})

test('Should tell the sender what the server holds', async () => {
  const { sync, puts, fire, answer } = makeSync()
  const loaded = state('AAPL')
  const first = state('KO')
  const second = state('MSFT')
  sync.loaded(loaded)
  sync.changed(first)
  fire()
  expect(puts[0].bases).toEqual([loaded])
  await answer(0, { kind: 'saved', rev: 5 })
  sync.changed(second)
  sync.flush()
  expect(puts[1].keepalive).toBe(true)
  expect(puts[1].bases).toEqual([first])
})

test('Should count a state whose save failed among those the server may hold', async () => {
  const { sync, puts, fire, answer } = makeSync()
  const loaded = state('AAPL')
  const first = state('KO')
  sync.loaded(loaded)
  sync.changed(first)
  fire()
  await answer(0, { kind: 'failed' })
  fire()
  expect(puts[1].bases).toEqual([loaded, first])
  await answer(1, { kind: 'failed' })
  sync.changed(state('MSFT'))
  fire()
  expect(puts[2].bases).toEqual([loaded, first])
})

const leftWhileSaving = () => {
  const setup = makeSync()
  const loaded = state('AAPL')
  const first = state('KO')
  const second = state('MSFT')
  setup.sync.loaded(loaded)
  setup.sync.changed(first)
  setup.fire()
  setup.sync.changed(second)
  setup.sync.flush()
  return { ...setup, loaded, first, second }
}

test('Should number every save and name the page it comes from', async () => {
  const { sync, puts, fire, answer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  fire()
  await answer(0, { kind: 'failed' })
  fire()
  await answer(1, { kind: 'saved', rev: 5 })
  sync.loaded(state('TSLA', 9))
  sync.changed(state('MSFT'))
  fire()
  expect(puts[0].link.page).toMatch(/^\S{1,64}$/)
  expect(puts.map((put) => put.link)).toEqual([1, 2, 3].map((seq) => ({ page: puts[0].link.page, seq })))
  const other = makeSync()
  other.sync.loaded(state('AAPL'))
  other.sync.changed(state('KO'))
  other.fire()
  expect(other.puts[0].link.page).not.toBe(puts[0].link.page)
})

test('Should send a newer change at once when the page is left with a save under way', () => {
  const { puts, loaded, first, second } = leftWhileSaving()
  expect(puts).toHaveLength(2)
  expect(puts[1].state.symbol).toBe(second.symbol)
  expect(puts[1].state.rev).toBe(4)
  expect(puts[1].keepalive).toBe(true)
  expect(puts[1].bases).toEqual([loaded, first])
  expect(puts[1].link.seq).toBeGreaterThan(puts[0].link.seq)
})

test('Should send nothing more when the page is left with only the save under way', () => {
  const { sync, puts, fire } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  fire()
  sync.flush()
  sync.flush()
  expect(puts).toHaveLength(1)
  expect(sync.hasUnsaved()).toBe(true)
})

test('Should send the newer change only once however often the page says it is being left', () => {
  const { sync, puts, fire } = leftWhileSaving()
  sync.flush()
  fire()
  expect(puts).toHaveLength(2)
})

test('Should go by the answer to the newest save, should the page stay', async () => {
  const { sync, puts, events, fire, answer, second } = leftWhileSaving()
  await answer(0, { kind: 'saved', rev: 5 })
  expect(events).toEqual([])
  expect(sync.hasUnsaved()).toBe(true)
  await answer(1, { kind: 'saved', rev: 6 })
  expect(events).toEqual(['saved'])
  expect(sync.rev()).toBe(6)
  expect(sync.hasUnsaved()).toBe(false)
  sync.changed(state('NVDA'))
  fire()
  expect(puts[2].bases).toEqual([second])
})

test.each(['conflict', 'failed'] as const)('Should pay no heed to a %s answer for a save it overtook', async (kind) => {
  const { events, answer } = leftWhileSaving()
  await answer(0, { kind })
  expect(events).toEqual([])
})

test('Should reload when the newest save was refused', async () => {
  const { events, answer } = leftWhileSaving()
  await answer(0, { kind: 'conflict' })
  await answer(1, { kind: 'conflict' })
  expect(events).toEqual(['conflict'])
})

test('Should try the newest change again on top of the save that did get written', async () => {
  const { puts, events, fire, answer, first, second } = leftWhileSaving()
  await answer(0, { kind: 'saved', rev: 5 })
  await answer(1, { kind: 'failed' })
  expect(events).toEqual(['failed'])
  fire()
  expect(puts[2].state).toMatchObject({ symbol: second.symbol, rev: 5 })
  expect(puts[2].bases).toEqual([first, second])
  await answer(2, { kind: 'saved', rev: 6 })
  expect(events).toEqual(['failed', 'saved'])
})

test('Should retry without waiting for the save it overtook', async () => {
  const { puts, fire, answer, pendingTimer, loaded, first, second } = leftWhileSaving()
  await answer(1, { kind: 'failed' })
  expect(pendingTimer()?.ms).toBe(5000)
  fire()
  expect(puts[2].state).toMatchObject({ symbol: second.symbol, rev: 4 })
  expect(puts[2].bases).toEqual([loaded, first, second])
  expect(puts[2].link.seq).toBeGreaterThan(puts[1].link.seq)
})

test('Should learn of the save it overtook even when that answer comes after the newest failed', async () => {
  const { sync, puts, events, fire, answer, first, second } = leftWhileSaving()
  await answer(1, { kind: 'failed' })
  await answer(0, { kind: 'saved', rev: 5 })
  expect(events).toEqual(['failed'])
  expect(sync.hasUnsaved()).toBe(true)
  fire()
  expect(puts[2].state.rev).toBe(5)
  expect(puts[2].bases).toEqual([first, second])
})

test('Should go back to no earlier revision or state when the save it overtook answers last', async () => {
  const { sync, puts, fire, answer, events, second } = leftWhileSaving()
  await answer(1, { kind: 'saved', rev: 6 })
  await answer(0, { kind: 'saved', rev: 5 })
  expect(sync.rev()).toBe(6)
  expect(events).toEqual(['saved'])
  sync.changed(state('NVDA'))
  fire()
  expect(puts[2].bases).toEqual([second])
})

test('Should save again at once after a fresh state, whatever was overtaken before it', async () => {
  const { sync, puts, fire, answer } = leftWhileSaving()
  const fresh = state('TSLA', 9)
  await answer(1, { kind: 'conflict' })
  sync.loaded(fresh)
  sync.changed(state('NVDA', 9))
  fire()
  expect(puts[2].state).toMatchObject({ symbol: 'NVDA', rev: 9 })
  expect(puts[2].bases).toEqual([fresh])
})

test('Should say that a save failed over settings doji cannot read, and try it again', async () => {
  const { sync, puts, events, fire, answer, pendingTimer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  fire()
  await answer(0, { kind: 'failed', unreadable: true })
  expect(events).toEqual(['unreadable'])
  expect(pendingTimer()?.ms).toBe(5000)
  fire()
  expect(puts[1].state.symbol).toBe('KO')
  expect(sync.hasUnsaved()).toBe(true)
})

// What `saveNow` has answered so far: null while it has not.
const asking = (saved: Promise<boolean>) => {
  const answer = { saved: null as boolean | null }
  saved.then((value) => (answer.saved = value))
  return answer
}

const told = () => new Promise((done) => setTimeout(done, 0))

test('Should say at once that everything is saved when nothing is waiting to be', async () => {
  const { sync, puts, fire, answer } = makeSync()
  sync.loaded(state('AAPL'))
  expect(await sync.saveNow()).toBe(true)
  sync.changed(state('KO'))
  fire()
  await answer(0, { kind: 'saved', rev: 5 })
  expect(await sync.saveNow()).toBe(true)
  expect(puts).toHaveLength(1)
})

test('Should send a waiting change at once, as a normal save, and answer when it is written', async () => {
  const { sync, puts, events, fire, answer, pendingTimer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  const asked = asking(sync.saveNow())
  expect(puts).toHaveLength(1)
  expect(puts[0].state.symbol).toBe('KO')
  expect(puts[0].keepalive).toBe(false)
  expect(pendingTimer()).toBeUndefined()
  await told()
  expect(asked.saved).toBeNull()
  await answer(0, { kind: 'saved', rev: 5 })
  expect(asked.saved).toBe(true)
  expect(events).toEqual(['saved'])
  fire()
  expect(puts).toHaveLength(1)
})

test('Should wait for the save in flight and send what changed meanwhile without a pause', async () => {
  const { sync, puts, fire, answer, pendingTimer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  fire()
  sync.changed(state('MSFT'))
  const asked = asking(sync.saveNow())
  expect(puts).toHaveLength(1)
  await answer(0, { kind: 'saved', rev: 5 })
  expect(puts).toHaveLength(2)
  expect(puts[1].state).toMatchObject({ symbol: 'MSFT', rev: 5 })
  expect(puts[1].keepalive).toBe(false)
  expect(pendingTimer()).toBeUndefined()
  expect(asked.saved).toBeNull()
  await answer(1, { kind: 'saved', rev: 6 })
  expect(asked.saved).toBe(true)
})

test('Should wait for a change made while it was already saving for whoever asked', async () => {
  const { sync, puts, answer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  const asked = asking(sync.saveNow())
  sync.changed(state('MSFT'))
  await answer(0, { kind: 'saved', rev: 5 })
  expect(asked.saved).toBeNull()
  expect(puts[1].state.symbol).toBe('MSFT')
  await answer(1, { kind: 'saved', rev: 6 })
  expect(asked.saved).toBe(true)
})

test.each<[string, SaveResult]>([
  ['fails', { kind: 'failed' }],
  ['is refused because the settings cannot be read', { kind: 'failed', unreadable: true }],
])('Should answer that it is not saved when the save %s, and still try again later', async (_name, result) => {
  const { sync, puts, fire, answer, pendingTimer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  const asked = asking(sync.saveNow())
  await answer(0, result)
  expect(asked.saved).toBe(false)
  expect(sync.hasUnsaved()).toBe(true)
  expect(pendingTimer()?.ms).toBe(5000)
  fire()
  expect(puts[1].state.symbol).toBe('KO')
})

test('Should try a change whose save failed at once when asked to save it now', async () => {
  const { sync, puts, fire, answer, pendingTimer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  fire()
  await answer(0, { kind: 'failed' })
  const asked = asking(sync.saveNow())
  expect(puts).toHaveLength(2)
  expect(pendingTimer()).toBeUndefined()
  await answer(1, { kind: 'saved', rev: 5 })
  expect(asked.saved).toBe(true)
})

test('Should answer that it is not saved when the change lost to other settings', async () => {
  const { sync, events, answer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  const asked = asking(sync.saveNow())
  await answer(0, { kind: 'conflict' })
  expect(asked.saved).toBe(false)
  expect(events).toEqual(['conflict'])
})

test.each([
  ['other settings are loaded', (sync: ReturnType<typeof makeSync>['sync']) => sync.loaded(state('NVDA', 9))],
  ['the app closes', (sync: ReturnType<typeof makeSync>['sync']) => sync.dispose()],
])('Should answer that it is not saved when %s before the save is answered', async (_name, interrupt) => {
  const { sync } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  const asked = asking(sync.saveNow())
  interrupt(sync)
  await told()
  expect(asked.saved).toBe(false)
})

test('Should answer everyone who asked, with one save', async () => {
  const { sync, puts, answer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  const first = asking(sync.saveNow())
  const second = asking(sync.saveNow())
  expect(puts).toHaveLength(1)
  await answer(0, { kind: 'saved', rev: 5 })
  expect([first.saved, second.saved]).toEqual([true, true])
})

test('Should answer by the save that went out as the page was left, which overtook the one asked for', async () => {
  const { sync, puts, answer } = makeSync()
  sync.loaded(state('AAPL'))
  sync.changed(state('KO'))
  const asked = asking(sync.saveNow())
  sync.changed(state('MSFT'))
  sync.flush()
  expect(puts).toHaveLength(2)
  await answer(0, { kind: 'conflict' })
  expect(asked.saved).toBeNull()
  await answer(1, { kind: 'saved', rev: 6 })
  expect(asked.saved).toBe(true)
})
