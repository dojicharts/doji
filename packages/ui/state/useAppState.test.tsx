import { act, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { translator } from '../../shared/i18n/translate'
import { type AppState, DEFAULT_STATE, type StateProblem } from '../../shared/types'
import { type Message, said } from '../i18n/message'
import type { SaveResult } from './stateSync'
import { useAppState } from './useAppState'

const en = translator('en')
const noticeText = (message: Message | null): string | null => said(en, message)

type Reply = 'ok' | 'conflict' | 'failed' | 'unreadable'

const makeApi = (initial: AppState = DEFAULT_STATE) => {
  const box = { server: initial, reply: 'ok' as Reply, loadFails: false, problem: null as StateProblem | null, repairFails: null as string | null }
  const puts: { state: AppState; keepalive: boolean }[] = []
  const api = {
    getState: vi.fn(async () => {
      if (box.loadFails) throw new Error('sin servidor')
      if (box.problem) throw Object.assign(new Error('unreadable_state'), { code: 'unreadable_state', problem: box.problem })
      return box.server
    }),
    repairState: vi.fn(async (_id: string): Promise<unknown> => {
      if (box.repairFails) throw Object.assign(new Error(box.repairFails), { code: box.repairFails })
      box.problem = null
      return { ok: true }
    }),
    putState: vi.fn(async (sent: AppState, keepalive = false): Promise<SaveResult> => {
      puts.push({ state: sent, keepalive })
      if (box.reply === 'failed') return { kind: 'failed' }
      if (box.reply === 'unreadable') return { kind: 'failed', unreadable: true }
      if (box.reply === 'conflict') return { kind: 'conflict' }
      box.server = { ...sent, rev: sent.rev + 1 }
      return { kind: 'saved', rev: box.server.rev }
    }),
  }
  return { api, box, puts }
}

const mount = async (setup = makeApi()) => {
  const view = renderHook(() => useAppState(setup.api))
  await act(async () => vi.advanceTimersByTimeAsync(0))
  return { ...setup, ...view }
}

const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms))

const realSetImmediate = globalThis.setImmediate
const nextTask = () => new Promise<void>((resolve) => realSetImmediate(() => resolve()))

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('Should load the saved state', async () => {
  const { result } = await mount()
  expect(result.current.state).toEqual(DEFAULT_STATE)
  expect(noticeText(result.current.notice)).toBe(null)
})

test('Should save a change 300 ms later with the revision it loaded', async () => {
  const { result, puts } = await mount()
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(299)
  expect(puts).toHaveLength(0)
  await wait(1)
  expect(puts).toHaveLength(1)
  expect(puts[0].state.theme).toBe('light')
  expect(puts[0].state.rev).toBe(1)
})

test('Should use the new revision for the next save', async () => {
  const { result, puts } = await mount()
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  act(() => result.current.dispatch({ type: 'setTimeframe', timeframe: 'W' }))
  await wait(300)
  expect(puts.map((put) => put.state.rev)).toEqual([1, 2])
})

test('Should not save when nothing changed', async () => {
  const { result, puts } = await mount()
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'doji' }))
  await wait(1000)
  expect(puts).toHaveLength(0)
})

test('Should reload the state and say so when another tab saved first', async () => {
  const { result, box } = await mount()
  box.reply = 'conflict'
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 9 }
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect(result.current.state?.symbol).toBe('KO')
  expect(result.current.state?.theme).toBe('doji')
  expect(noticeText(result.current.notice)).toBe('The settings changed in another tab and were reloaded')
  expect(result.current.unsaved).toBe(true)
})

test('Should save with the reloaded revision after a conflict', async () => {
  const { result, box, puts } = await mount()
  box.reply = 'conflict'
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 9 }
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  box.reply = 'ok'
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect(puts.at(-1)?.state.rev).toBe(9)
  expect(puts.at(-1)?.state.symbol).toBe('KO')
})

test('Should warn when a save fails, retry, and clear the warning once saved', async () => {
  const { result, box, puts } = await mount()
  box.reply = 'failed'
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect(noticeText(result.current.notice)).toBe('Could not save your changes')
  expect(result.current.unsaved).toBe(true)
  box.reply = 'ok'
  await wait(5000)
  expect(puts).toHaveLength(2)
  expect(noticeText(result.current.notice)).toBe(null)
  expect(result.current.unsaved).toBe(false)
})

test('Should pick up what another tab saved when this one becomes visible again', async () => {
  const { result, box } = await mount()
  box.server = { ...DEFAULT_STATE, symbol: 'MSFT', rev: 5 }
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(result.current.state?.symbol).toBe('MSFT')
  expect(noticeText(result.current.notice)).toBe(null)
})

test('Should not reload over a change that is still unsaved', async () => {
  const { result, api } = await mount()
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(api.getState).toHaveBeenCalledTimes(1)
  expect(result.current.state?.theme).toBe('light')
})

test('Should send a change made while a save is under way when the page is left, as a later save of the same page', async () => {
  const setup = makeApi()
  const links: unknown[] = []
  setup.api.putState = vi.fn((_sent: AppState, _keepalive?: boolean, _bases?: AppState[], link?: unknown) => {
    links.push(link)
    return new Promise<SaveResult>(() => undefined)
  })
  const { result } = await mount(setup)
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  act(() => result.current.dispatch({ type: 'setTimeframe', timeframe: 'W' }))
  await act(async () => {
    window.dispatchEvent(new Event('pagehide'))
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(links).toHaveLength(2)
  const [one, two] = links as { page: string; seq: number }[]
  expect(two.page).toBe(one.page)
  expect(two.seq).toBeGreaterThan(one.seq)
})

test('Should send an unsaved change at once when the page is being left', async () => {
  const { result, puts } = await mount()
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await act(async () => {
    window.dispatchEvent(new Event('pagehide'))
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(puts).toHaveLength(1)
  expect(puts[0].keepalive).toBe(true)
})

test('Should say when the state could not be loaded and load it on retry', async () => {
  const setup = makeApi()
  setup.box.loadFails = true
  const { result, box } = await mount(setup)
  expect(result.current.loadFailed).toBe(true)
  expect(result.current.state).toBe(null)
  box.loadFails = false
  await act(async () => {
    result.current.retry()
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(result.current.loadFailed).toBe(false)
  expect(result.current.state).toEqual(DEFAULT_STATE)
})

test('Should pick up within five seconds what was saved from outside while the tab is visible', async () => {
  const { result, box } = await mount()
  box.server = { ...DEFAULT_STATE, symbol: 'MSFT', rev: 5 }
  await wait(4_000)
  expect(result.current.state?.symbol).toBe('AAPL')
  await wait(1_000)
  expect(result.current.state?.symbol).toBe('MSFT')
  expect(noticeText(result.current.notice)).toBe(null)
})

test('Should pick up at once what the server saved when asked to look again', async () => {
  const { result, box } = await mount()
  box.server = { ...DEFAULT_STATE, symbol: 'MSFT', rev: 5 }
  act(() => result.current.refresh())
  await wait(0)
  expect(result.current.state?.symbol).toBe('MSFT')
})

test('Should not ask for the state again while nothing is visible', async () => {
  const { api } = await mount()
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await wait(15_000)
  expect(api.getState).toHaveBeenCalledTimes(1)
  visibility.mockRestore()
})

test('Should count every time the state is replaced by the one on the server', async () => {
  const { result, box } = await mount()
  expect(result.current.replaced).toBe(1)
  box.server = { ...DEFAULT_STATE, symbol: 'MSFT', rev: 5 }
  await wait(5_000)
  expect(result.current.replaced).toBe(2)
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  expect(result.current.replaced).toBe(2)
})

test('Should ignore a check that answers with an older revision than the one just saved', async () => {
  const { result, api, box } = await mount()
  const before = box.server
  let answer: (state: AppState) => void = () => undefined
  api.getState.mockImplementationOnce(
    () =>
      new Promise<AppState>((resolve) => {
        answer = resolve
      }),
  )
  await wait(5_000)
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  await act(async () => {
    answer(before)
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(result.current.state?.theme).toBe('light')
  act(() => result.current.dispatch({ type: 'setSymbol', symbol: 'MSFT' }))
  await wait(300)
  expect(box.server.symbol).toBe('MSFT')
  expect(noticeText(result.current.notice)).toBe(null)
})

test('Should not save settings it only picked up when newer ones arrive before React is done with them', async () => {
  const { result, api, puts } = await mount()
  const answers: ((state: AppState) => void)[] = []
  api.getState.mockImplementation(() => new Promise<AppState>((resolve) => answers.push(resolve)))
  act(() => {
    result.current.refresh()
    result.current.refresh()
  })
  expect(answers).toHaveLength(2)
  answers[0]({ ...DEFAULT_STATE, symbol: 'MSFT', rev: 2 })
  await nextTask()
  await nextTask()
  answers[1]({ ...DEFAULT_STATE, symbol: 'NVDA', rev: 3 })
  await nextTask()
  await nextTask()
  await wait(1_000)
  expect(result.current.state?.symbol).toBe('NVDA')
  expect(puts).toEqual([])
  expect(noticeText(result.current.notice)).toBe(null)
})

const DRIVE_NOTICE = 'Your settings were replaced by the copy in Google Drive.'
const RELOADED_NOTICE = 'The settings changed in another tab and were reloaded'

type Why = { message: Message; rev: number } | null

const withReason = (whyReloaded: (rev: number, since: number, refused: boolean) => Promise<Why>) => {
  const setup = makeApi()
  return { ...setup, api: { ...setup.api, whyReloaded: vi.fn(whyReloaded) } }
}

const UNSAVED_NOTICE = 'Replaced by Google Drive. Last change not saved.'

const driveReplaced = (replacedRev: number) => async (rev: number, since: number, refused: boolean): Promise<Why> => {
  if (replacedRev <= since || replacedRev > rev) return null
  const key = refused ? 'reload.copy.refused' : 'reload.copy.seen'
  return { message: { key } satisfies Message, rev: replacedRev }
}

const openedOn = async (rev: number, setup = withReason(driveReplaced(5))) => {
  setup.box.server = { ...DEFAULT_STATE, rev }
  return mount(setup)
}

test('Should say on opening that the settings were replaced by the copy in Google Drive', async () => {
  const setup = withReason(driveReplaced(5))
  const { result } = await openedOn(5, setup)
  expect(setup.api.whyReloaded).toHaveBeenCalledWith(5, 4, false)
  expect(noticeText(result.current.notice)).toBe(DRIVE_NOTICE)
  expect(result.current.unsaved).toBe(false)
})

test('Should say nothing on opening when Google Drive did not just replace the settings', async () => {
  const { result } = await openedOn(6)
  expect(noticeText(result.current.notice)).toBe(null)
})

test('Should say on opening that Google Drive replaced the settings this browser last saw, even after another save', async () => {
  const first = await openedOn(3)
  first.unmount()
  const setup = withReason(driveReplaced(5))
  const { result } = await openedOn(7, setup)
  expect(setup.api.whyReloaded).toHaveBeenCalledWith(7, 3, false)
  expect(noticeText(result.current.notice)).toBe(DRIVE_NOTICE)
})

test('Should not repeat on opening a replacement this browser already saw', async () => {
  const first = await openedOn(5)
  first.unmount()
  const again = await openedOn(5)
  expect(noticeText(again.result.current.notice)).toBe(null)
  again.unmount()
  const later = await openedOn(8)
  expect(noticeText(later.result.current.notice)).toBe(null)
})

test('Should say it on opening when the revisions started again since this browser last looked', async () => {
  const first = await openedOn(40)
  first.unmount()
  const { result } = await openedOn(5)
  expect(noticeText(result.current.notice)).toBe(DRIVE_NOTICE)
})

test('Should still say it on opening when the app loads twice, as it does while it is being developed', async () => {
  const first = await openedOn(3)
  first.unmount()
  const setup = withReason(driveReplaced(5))
  setup.box.server = { ...DEFAULT_STATE, rev: 7 }
  const { result } = renderHook(() => useAppState(setup.api), { wrapper: StrictMode })
  await wait(0)
  expect(setup.api.getState).toHaveBeenCalledTimes(2)
  expect(noticeText(result.current.notice)).toBe(DRIVE_NOTICE)
})

test('Should open as usual where the browser keeps nothing', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  const { result } = await openedOn(5)
  expect(result.current.state?.rev).toBe(5)
  expect(noticeText(result.current.notice)).toBe(DRIVE_NOTICE)
})

test('Should say when the settings it picks up were replaced by the copy in Google Drive', async () => {
  const setup = withReason(driveReplaced(5))
  const { result, box } = await mount(setup)
  expect(noticeText(result.current.notice)).toBe(null)
  box.server = { ...DEFAULT_STATE, symbol: 'MSFT', rev: 5 }
  await wait(5_000)
  expect(result.current.state?.symbol).toBe('MSFT')
  expect(noticeText(result.current.notice)).toBe(DRIVE_NOTICE)
  expect(result.current.unsaved).toBe(false)
})

test('Should say that Google Drive replaced the settings when a save landed on them before they were picked up', async () => {
  const { result, box } = await mount(withReason(driveReplaced(5)))
  box.server = { ...DEFAULT_STATE, symbol: 'MSFT', rev: 6 }
  await wait(5_000)
  expect(noticeText(result.current.notice)).toBe(DRIVE_NOTICE)
})

test('Should say it when a save collides with a change made on top of the copy of Google Drive', async () => {
  const { result, box } = await mount(withReason(driveReplaced(5)))
  box.reply = 'conflict'
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 6 }
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect(noticeText(result.current.notice)).toBe(UNSAVED_NOTICE)
})

test('Should say that Google Drive replaced the settings and the last change was not saved when a save collides', async () => {
  const { result, box } = await mount(withReason(driveReplaced(9)))
  box.reply = 'conflict'
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 9 }
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect(result.current.state?.symbol).toBe('KO')
  expect(noticeText(result.current.notice)).toBe(UNSAVED_NOTICE)
  expect(result.current.unsaved).toBe(true)
})

const slowReason = () => {
  let answer: (why: Why) => void = () => undefined
  const setup = withReason(() => new Promise<Why>((done) => (answer = done)))
  const arrive = () =>
    act(async () => {
      answer({ message: { key: 'reload.copy.refused' }, rev: 9 })
      await vi.advanceTimersByTimeAsync(0)
    })
  return { setup, arrive }
}

test.each([
  ['saved', 'ok', null],
  ['could not be saved', 'failed', 'Could not save your changes'],
] as const)('Should not bring back an old reason once a later change %s', async (_name, reply, notice) => {
  const { setup, arrive } = slowReason()
  const { result, box } = await mount(setup)
  box.reply = 'conflict'
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 9 }
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  box.reply = reply
  act(() => result.current.dispatch({ type: 'setTimeframe', timeframe: 'W' }))
  await wait(300)
  await arrive()
  expect(noticeText(result.current.notice)).toBe(notice)
})

test('Should keep naming another tab when Google Drive had nothing to do with the reload', async () => {
  const { result, box } = await openedOn(5)
  box.reply = 'conflict'
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 9 }
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect(noticeText(result.current.notice)).toBe(RELOADED_NOTICE)
})

test('Should reload as before when it cannot find out why', async () => {
  const setup = withReason(async () => {
    throw new Error('sin servidor')
  })
  const { result, box } = await mount(setup)
  box.server = { ...DEFAULT_STATE, symbol: 'MSFT', rev: 5 }
  await wait(5_000)
  expect(result.current.state?.symbol).toBe('MSFT')
  expect(noticeText(result.current.notice)).toBe(null)
})

test('Should not bring up an old reason after the settings were reloaded again', async () => {
  let answer: (why: Why) => void = () => undefined
  const setup = withReason(
    (rev) =>
      new Promise<Why>((done) => {
        if (rev === 5) answer = done
        else done(null)
      }),
  )
  const { result, box } = await mount(setup)
  box.server = { ...DEFAULT_STATE, symbol: 'MSFT', rev: 5 }
  await wait(5_000)
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 6 }
  await wait(5_000)
  await act(async () => {
    answer({ message: { key: 'reload.copy.seen' }, rev: 5 })
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(noticeText(result.current.notice)).toBe(null)
})

test('Should put aside a notice that only informs, and tell of a later replacement', async () => {
  const setup = withReason(driveReplaced(5))
  const { result, box } = await mount(setup)
  box.server = { ...DEFAULT_STATE, symbol: 'MSFT', rev: 5 }
  await wait(5_000)
  act(() => result.current.dismissNews())
  expect(noticeText(result.current.notice)).toBeNull()
  setup.api.whyReloaded.mockImplementation(driveReplaced(8))
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 8 }
  await wait(5_000)
  expect(noticeText(result.current.notice)).toBe(DRIVE_NOTICE)
})

test('Should put aside the reason of a reload still on its way when it only informs', async () => {
  const { setup, arrive } = slowReason()
  const { result } = await mount(setup)
  act(() => result.current.dismissNews())
  await arrive()
  expect(noticeText(result.current.notice)).toBeNull()
})

test('Should still tell why a change was not saved when the reason arrives after news were put aside', async () => {
  const { setup, arrive } = slowReason()
  const { result, box } = await mount(setup)
  box.reply = 'conflict'
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 9 }
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  act(() => result.current.dismissNews())
  await arrive()
  expect(noticeText(result.current.notice)).toBe(UNSAVED_NOTICE)
})

test('Should keep the notice of a change not saved when asked to put news aside', async () => {
  const { result, box } = await mount()
  box.reply = 'failed'
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  act(() => result.current.dismissNews())
  expect(noticeText(result.current.notice)).toBe('Could not save your changes')
})

test('Should take away the notice of a change lost to Google Drive once the news are seen, and keep any other not saved', async () => {
  const lost = await mount(withReason(driveReplaced(8)))
  lost.box.reply = 'conflict'
  lost.box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 8 }
  act(() => lost.result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect([noticeText(lost.result.current.notice), lost.result.current.unsaved]).toEqual([UNSAVED_NOTICE, true])
  act(() => lost.result.current.dismissNews())
  expect(noticeText(lost.result.current.notice)).toBe(UNSAVED_NOTICE)
  act(() => lost.result.current.dismissNews(true))
  expect(noticeText(lost.result.current.notice)).toBeNull()
  lost.unmount()
  const failed = await mount()
  failed.box.reply = 'failed'
  act(() => failed.result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  act(() => failed.result.current.dismissNews(true))
  expect(noticeText(failed.result.current.notice)).toBe('Could not save your changes')
})

test('Should report a reload by Google Drive as news, live only when it happens with the page open', async () => {
  const opening = await openedOn(5)
  expect(opening.result.current.driveReload).toEqual({ rev: 5, refused: false, live: false, seq: 1 })
  opening.unmount()
  localStorage.clear()
  const replacing = withReason(driveReplaced(5))
  const setup = (rev: number) => replacing.api.whyReloaded.mockImplementation(driveReplaced(rev))
  const { result, box } = await mount(replacing)
  expect(result.current.driveReload).toBeNull()
  box.server = { ...DEFAULT_STATE, symbol: 'MSFT', rev: 5 }
  await wait(5_000)
  expect(result.current.driveReload).toEqual({ rev: 5, refused: false, live: true, seq: 1 })
  setup(8)
  box.reply = 'conflict'
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 8 }
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect(result.current.driveReload).toEqual({ rev: 8, refused: true, live: true, seq: 2 })
  act(() => result.current.dismissNews())
  expect(result.current.driveReload).toEqual({ rev: 8, refused: true, live: true, seq: 2 })
})

test('Should report nothing to Google Drive of a reload that is another tab’s doing', async () => {
  const { result, box } = await openedOn(5)
  const opened = result.current.driveReload
  box.reply = 'conflict'
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 9 }
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect(result.current.driveReload).toBe(opened)
})

test('Should mark the notice as one from Google Drive', async () => {
  const { result, box } = await mount(withReason(driveReplaced(5)))
  box.server = { ...DEFAULT_STATE, symbol: 'MSFT', rev: 5 }
  await wait(5_000)
  expect(result.current.noticeFromDrive).toBe(true)
  box.reply = 'failed'
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect([noticeText(result.current.notice), result.current.noticeFromDrive]).toEqual(['Could not save your changes', false])
})

test('Should report a change of Drive though a later save has had its say before the reason arrives', async () => {
  const { setup, arrive } = slowReason()
  const { result, box } = await mount(setup)
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 9 }
  await wait(5_000)
  act(() => result.current.dispatch({ type: 'setTimeframe', timeframe: 'W' }))
  await wait(300)
  await arrive()
  expect(noticeText(result.current.notice)).toBeNull()
  expect(result.current.driveReload).toMatchObject({ rev: 9, live: true })
})

const PROBLEM: StateProblem = { id: 'p1', kind: 'parts', parts: ['lines'] }
const UNREADABLE = 'Nothing is saved: doji cannot read state.json.'

const opened = async (problem: StateProblem = PROBLEM) => {
  const setup = makeApi()
  setup.box.problem = problem
  return mount(setup)
}

test('Should say what is wrong instead of opening settings that cannot be read', async () => {
  const { result, puts } = await opened()
  expect(result.current.problem).toEqual(PROBLEM)
  expect(result.current.state).toBeNull()
  expect(result.current.loadFailed).toBe(false)
  await wait(20_000)
  expect(puts).toEqual([])
})

test('Should look every five seconds and open by itself once the settings can be read', async () => {
  const { result, api, box } = await opened()
  const asked = api.getState.mock.calls.length
  await wait(5000)
  expect(api.getState.mock.calls.length).toBe(asked + 1)
  box.problem = { id: 'p2', kind: 'json', parts: [] }
  await wait(5000)
  expect(result.current.problem).toEqual(box.problem)
  box.problem = null
  await wait(5000)
  expect(result.current.problem).toBeNull()
  expect(result.current.state).toEqual(DEFAULT_STATE)
})

test('Should leave what is wrong on screen while doji does not answer', async () => {
  const { result, box } = await opened()
  box.loadFails = true
  await wait(5000)
  expect(result.current.problem).toEqual(PROBLEM)
  expect(result.current.loadFailed).toBe(false)
})

test('Should not look at settings that cannot be read while nothing is visible', async () => {
  const { api } = await opened()
  const asked = api.getState.mock.calls.length
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await wait(10_000)
  expect(api.getState.mock.calls.length).toBe(asked)
})

test('Should say what is wrong when retrying finds settings that cannot be read', async () => {
  const setup = makeApi()
  setup.box.loadFails = true
  const { result, box } = await mount(setup)
  box.loadFails = false
  box.problem = PROBLEM
  await act(async () => result.current.retry())
  expect([result.current.problem, result.current.loadFailed]).toEqual([PROBLEM, false])
})

test('Should tell doji to go on about the problem on screen, and open', async () => {
  const { result, api } = await opened()
  await act(async () => result.current.repair())
  expect(api.repairState.mock.calls).toEqual([['p1']])
  expect(result.current.problem).toBeNull()
  expect(result.current.state).toEqual(DEFAULT_STATE)
})

test('Should show the new problem when the settings changed since the one shown', async () => {
  const { result, box } = await opened()
  box.repairFails = 'conflict'
  box.problem = { id: 'p2', kind: 'json', parts: [] }
  await act(async () => result.current.repair())
  expect(result.current.problem?.id).toBe('p2')
  expect(result.current.repairFailed).toBe(false)
})

test('Should say when going on did not work, until the problem changes', async () => {
  const { result, box } = await opened()
  box.repairFails = 'internal'
  await act(async () => result.current.repair())
  expect(result.current.repairFailed).toBe(true)
  expect(result.current.problem).toEqual(PROBLEM)
  await wait(5000)
  expect(result.current.repairFailed).toBe(true)
  box.problem = { id: 'p2', kind: 'json', parts: [] }
  await wait(5000)
  expect(result.current.repairFailed).toBe(false)
})

test('Should say it is going on while it does, and ask only once', async () => {
  const setup = makeApi()
  let answer = () => undefined as void
  setup.api.repairState.mockImplementation(() => new Promise<void>((done) => (answer = done)))
  setup.box.problem = PROBLEM
  const { result, api, box } = await mount(setup)
  act(() => void result.current.repair())
  expect(result.current.repairing).toBe(true)
  act(() => void result.current.repair())
  expect(api.repairState).toHaveBeenCalledTimes(1)
  box.problem = null
  await act(async () => answer())
  expect([result.current.repairing, result.current.problem]).toEqual([false, null])
})

test('Should not undo a change made once open with a look asked for before', async () => {
  const { result, api, box } = await opened()
  let late = (_state: AppState) => undefined as void
  api.getState.mockImplementationOnce(() => new Promise<AppState>((done) => (late = done)))
  await wait(5000)
  box.problem = null
  await wait(5000)
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await act(async () => late(DEFAULT_STATE))
  expect(result.current.state?.theme).toBe('light')
})

test('Should say in an open page that nothing is saved while the settings cannot be read, until they can', async () => {
  const { result, box } = await mount()
  box.problem = PROBLEM
  await wait(5000)
  expect([noticeText(result.current.notice), result.current.unsaved]).toEqual([UNREADABLE, true])
  expect(result.current.problem).toBeNull()
  act(() => result.current.dismissNews())
  expect(noticeText(result.current.notice)).toBe(UNREADABLE)
  box.problem = null
  await wait(5000)
  expect(noticeText(result.current.notice)).toBeNull()
})

test('Should leave another notice alone when a look at the settings works', async () => {
  const { result, box } = await mount()
  box.reply = 'conflict'
  box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 9 }
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  await wait(5000)
  expect(noticeText(result.current.notice)).toBe('The settings changed in another tab and were reloaded')
})

test('Should say that nothing is saved when a save finds settings that cannot be read, until one works', async () => {
  const { result, box } = await mount()
  box.reply = 'unreadable'
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect([noticeText(result.current.notice), result.current.unsaved]).toEqual([UNREADABLE, true])
  box.reply = 'ok'
  await wait(5000)
  expect(noticeText(result.current.notice)).toBeNull()
  expect(box.server.theme).toBe('light')
})

test('Should say that nothing is saved when the settings cannot be read after a refused save', async () => {
  const { result, box } = await mount()
  box.reply = 'conflict'
  box.problem = PROBLEM
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect([noticeText(result.current.notice), result.current.unsaved]).toEqual([UNREADABLE, true])
})

// As after starting over, once doji restarts before anything else is saved.
test('Should show settings whose revisions started again', async () => {
  const setup = makeApi()
  setup.box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 9 }
  const { result, box, puts } = await mount(setup)
  box.server = DEFAULT_STATE
  await wait(5000)
  expect(result.current.state).toEqual(DEFAULT_STATE)
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  expect(puts.map((put) => [put.state.symbol, put.state.rev])).toEqual([[DEFAULT_STATE.symbol, 1]])
})

test('Should keep a change over an answer asked for before the revisions started again', async () => {
  const setup = makeApi()
  setup.box.server = { ...DEFAULT_STATE, symbol: 'KO', rev: 9 }
  const { result, box, api } = await mount(setup)
  let late = (_state: AppState) => undefined as void
  api.getState.mockImplementationOnce(() => new Promise<AppState>((done) => (late = done)))
  await wait(5000)
  box.server = DEFAULT_STATE
  await wait(5000)
  act(() => result.current.dispatch({ type: 'setTheme', theme: 'light' }))
  await wait(300)
  await act(async () => late(DEFAULT_STATE))
  expect(result.current.state?.theme).toBe('light')
})

test('Should save at once, when asked, a change still inside its pause', async () => {
  const { result, puts, box } = await mount()
  act(() => result.current.dispatch({ type: 'setNote', symbol: 'AAPL', text: 'before leaving' }))
  await wait(100)
  expect(puts).toHaveLength(0)
  let saved: boolean | null = null
  await act(async () => {
    saved = await result.current.saveNow()
  })
  expect(saved).toBe(true)
  expect(puts.map((put) => [put.state.notes.AAPL, put.keepalive])).toEqual([['before leaving', false]])
  expect(box.server.notes.AAPL).toBe('before leaving')
})

test('Should say that the change is not saved when saving it at once fails, and keep the notice', async () => {
  const { result, box } = await mount()
  box.reply = 'failed'
  act(() => result.current.dispatch({ type: 'setNote', symbol: 'AAPL', text: 'before leaving' }))
  let saved: boolean | null = null
  await act(async () => {
    saved = await result.current.saveNow()
  })
  expect(saved).toBe(false)
  expect(noticeText(result.current.notice)).toBe('Could not save your changes')
})
