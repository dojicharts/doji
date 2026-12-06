import { mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { normalizeState } from '../shared/normalizeState'
import { STATE_FORMAT, docOf } from '../shared/stateDoc'
import { type AlertEvent, type AppState, DEFAULT_STATE, type TrendLine } from '../shared/types'
import { createNodeFiles } from '../../apps/server/node/files'
import { type LocalStateFile, createStateStore, isUnreadableState } from './stateStore'

const validLine: TrendLine = {
  id: 'a',
  pane: 'price',
  timeframe: 'D',
  p1: { date: '2026-11-02', value: 200 },
  p2: { date: '2026-11-20', value: 230 },
  color: '#F23645',
  width: 3,
  extendRight: true,
  pricedAt: '2026-11-21',
}

const makeStore = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'doji-state-'))
  const file = join(dir, 'nested', 'state.json')
  let clock = new Date(2026, 10, 23, 12, 0, 0).getTime()
  const store = createStateStore(createNodeFiles(join(dir, 'nested')), () => new Date(clock))
  const advanceSeconds = (seconds: number) => {
    clock += seconds * 1000
  }
  const advanceDays = (days: number) => advanceSeconds(days * 24 * 60 * 60)
  // The revision a copy brought from elsewhere takes at the moment of the clock.
  const broughtAt = () => clock
  const replaced = async (state: AppState, baseRev: number): Promise<number> => {
    const outcome = await store.replace(docOf(state), baseRev)
    if (!outcome.ok) throw new Error('refused')
    return outcome.rev
  }
  return { store, dir: join(dir, 'nested'), file, advanceDays, advanceSeconds, broughtAt, replaced }
}

const wrote = (rev: number) => ({ ok: true, rev, lineage: expect.any(String) })

test('Should return the defaults when the file does not exist', async () => {
  const { store } = await makeStore()
  expect(await store.read()).toEqual(DEFAULT_STATE)
})

test('Should round-trip a state through disk', async () => {
  const { store, dir } = await makeStore()
  const state: AppState = { ...DEFAULT_STATE, theme: 'light', symbol: 'KO', lines: { KO: [validLine] } }
  expect(await store.save(state, 1)).toEqual(wrote(2))
  expect(await store.read()).toEqual({ ...state, rev: 2 })
  expect(await readdir(dir)).toEqual(['state.json'])
})

test('Should refuse a save based on an older revision and keep what is on disk', async () => {
  const { store } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  expect(await store.save({ ...DEFAULT_STATE, symbol: 'MSFT' }, 1)).toEqual({ ok: false, reason: 'conflict' })
  expect((await store.read()).symbol).toBe('KO')
})

test('Should accept only the first of several saves made from the same revision', async () => {
  const { store, dir } = await makeStore()
  const states = ['AAPL', 'MSFT', 'KO', 'NVDA'].map((symbol) => ({ ...DEFAULT_STATE, symbol }))
  const outcomes = await Promise.all(states.map((state) => store.save(state, 1)))
  expect(outcomes.map((outcome) => outcome.ok)).toEqual([true, false, false, false])
  expect((await store.read()).symbol).toBe('AAPL')
  expect(await readdir(dir)).toEqual(['state.json'])
})

test('Should accept a chain of saves each based on the previous one', async () => {
  const { store } = await makeStore()
  const first = await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  const second = await store.save({ ...DEFAULT_STATE, symbol: 'MSFT' }, first.ok ? first.rev : -1)
  expect(second).toEqual(wrote(3))
  expect((await store.read()).symbol).toBe('MSFT')
})

test('Should normalise what it saves', async () => {
  const { store } = await makeStore()
  await store.save({ theme: 'light', basura: true } as unknown as AppState, 1)
  expect(await store.read()).toEqual({ ...DEFAULT_STATE, theme: 'light', rev: 2 })
})

test('Should fail loudly instead of returning defaults when the file cannot be read', async () => {
  const { store, file } = await makeStore()
  await mkdir(file, { recursive: true })
  await expect(store.read()).rejects.toThrow()
  await expect(store.save(DEFAULT_STATE, 1)).rejects.toThrow()
  await rm(file, { recursive: true })
})

test('Should keep one backup per day of the file as it was before the first save of that day', async () => {
  const { store, dir, advanceDays } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  await store.save({ ...DEFAULT_STATE, symbol: 'MSFT' }, 2)
  expect(await readdir(dir)).toEqual(['state.json'])
  advanceDays(1)
  await store.save({ ...DEFAULT_STATE, symbol: 'NVDA' }, 3)
  await store.save({ ...DEFAULT_STATE, symbol: 'AAPL' }, 4)
  expect((await readdir(dir)).sort()).toEqual(['state.json', 'state.json.bak-2026-11-24'])
  const backup = JSON.parse(await readFile(join(dir, 'state.json.bak-2026-11-24'), 'utf8')) as AppState
  expect(backup.symbol).toBe('MSFT')
})

test('Should keep only the seven most recent backups', async () => {
  const { store, dir, advanceDays } = await makeStore()
  await store.save(DEFAULT_STATE, 1)
  for (let day = 0; day < 10; day += 1) {
    advanceDays(1)
    await store.save(DEFAULT_STATE, day + 2)
  }
  const backups = (await readdir(dir)).filter((name) => name.includes('.bak-')).sort()
  expect(backups).toHaveLength(7)
  expect(backups[0]).toBe('state.json.bak-2026-11-27')
  expect(backups[6]).toBe('state.json.bak-2026-12-03')
})

test('Should keep a copy of the file it replaces even when today already has one', async () => {
  const { store, dir, advanceDays, broughtAt } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  advanceDays(1)
  await store.save({ ...DEFAULT_STATE, symbol: 'MSFT' }, 2)
  expect(await store.replace(docOf({ ...DEFAULT_STATE, symbol: 'NVDA' }), 3)).toEqual(wrote(broughtAt()))
  expect((await store.read()).symbol).toBe('NVDA')
  expect((await readdir(dir)).sort()).toEqual(['state.json', 'state.json.bak-2026-11-24', 'state.json.bak-2026-11-24-120000'])
  const daily = JSON.parse(await readFile(join(dir, 'state.json.bak-2026-11-24'), 'utf8')) as AppState
  const replaced = JSON.parse(await readFile(join(dir, 'state.json.bak-2026-11-24-120000'), 'utf8')) as AppState
  expect([daily.symbol, replaced.symbol]).toEqual(['KO', 'MSFT'])
})

test('Should keep a copy under the day when the file it replaces is the first change of the day', async () => {
  const { store, dir } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  await store.replace(docOf({ ...DEFAULT_STATE, symbol: 'NVDA' }), 2)
  expect((await readdir(dir)).sort()).toEqual(['state.json', 'state.json.bak-2026-11-23'])
  expect(JSON.parse(await readFile(join(dir, 'state.json.bak-2026-11-23'), 'utf8'))).toMatchObject({ symbol: 'KO' })
})

test('Should never overwrite an earlier copy when it replaces twice in the same second', async () => {
  const { store, dir, replaced } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  let rev = await replaced({ ...DEFAULT_STATE, symbol: 'MSFT' }, 2)
  rev = await replaced({ ...DEFAULT_STATE, symbol: 'NVDA' }, rev)
  await replaced({ ...DEFAULT_STATE, symbol: 'AAPL' }, rev)
  const copies = (await readdir(dir)).filter((name) => name.includes('.bak-')).sort()
  const symbols = await Promise.all(copies.map(async (name) => (JSON.parse(await readFile(join(dir, name), 'utf8')) as AppState).symbol))
  expect(symbols).toEqual(['KO', 'MSFT', 'NVDA'])
})

test('Should refuse to replace a state that changed since it was read', async () => {
  const { store, dir } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  expect(await store.replace(docOf({ ...DEFAULT_STATE, symbol: 'MSFT' }), 1)).toEqual({ ok: false, reason: 'conflict' })
  expect((await store.read()).symbol).toBe('KO')
  expect(await readdir(dir)).toEqual(['state.json'])
})

const copiesIn = async (dir: string) => {
  const names = (await readdir(dir)).filter((name) => name.includes('.bak-'))
  const daily = names.filter((name) => /\.bak-\d{4}-\d{2}-\d{2}$/.test(name)).sort()
  const replaced = names.filter((name) => !daily.includes(name)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const symbolsOf = (list: string[]) =>
    Promise.all(list.map(async (name) => (JSON.parse(await readFile(join(dir, name), 'utf8')) as AppState).symbol))
  return { daily, replaced, symbolsOf }
}

test('Should keep seven daily copies and, apart from them, the ten last ones it replaced', async () => {
  const { store, dir, advanceDays, advanceSeconds, replaced: replace } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  let rev = 2
  for (let day = 0; day < 8; day += 1) {
    advanceDays(1)
    await store.save({ ...DEFAULT_STATE, symbol: `DAY${day}` }, rev++)
  }
  for (let turn = 0; turn < 12; turn += 1) {
    advanceSeconds(1)
    rev = await replace({ ...DEFAULT_STATE, symbol: `NEW${turn}` }, rev)
  }
  const { daily, replaced, symbolsOf } = await copiesIn(dir)
  expect(daily).toEqual([25, 26, 27, 28, 29, 30].map((day) => `state.json.bak-2026-11-${day}`).concat('state.json.bak-2026-12-01'))
  expect(replaced).toHaveLength(10)
  expect(await symbolsOf(replaced)).toEqual(Array.from({ length: 10 }, (_, index) => `NEW${index + 1}`))
})

test('Should keep the newest replaced copies even when many are made in one second', async () => {
  const { store, dir, replaced: replace } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  let rev = 2
  for (let turn = 0; turn < 14; turn += 1) rev = await replace({ ...DEFAULT_STATE, symbol: `NEW${turn}` }, rev)
  const { daily, replaced, symbolsOf } = await copiesIn(dir)
  expect(await symbolsOf(daily)).toEqual(['KO'])
  expect(await symbolsOf(replaced)).toEqual(Array.from({ length: 10 }, (_, index) => `NEW${index + 3}`))
})

test('Should tell replaced copies from daily ones whatever the file is called', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'doji-state-'))
  let clock = new Date(2026, 10, 23, 9, 0, 0).getTime()
  const store = createStateStore(createNodeFiles(dir), () => new Date(clock), 'my (state).json')
  await store.save(DEFAULT_STATE, 1)
  for (let turn = 0; turn < 12; turn += 1) {
    clock += 1000
    await store.replace(docOf(DEFAULT_STATE), (await store.read()).rev)
  }
  const { daily, replaced } = await copiesIn(dir)
  expect(daily).toEqual(['my (state).json.bak-2026-11-23'])
  expect(replaced).toHaveLength(10)
  expect(replaced[0]).toBe('my (state).json.bak-2026-11-23-090003')
})

test('Should say when the file last changed, and nothing while there is no file', async () => {
  const { store, file } = await makeStore()
  expect(await store.changedAt()).toBeNull()
  await store.save(DEFAULT_STATE, 1)
  const moment = new Date('2026-11-20T10:30:00.000Z')
  await utimes(file, moment, moment)
  expect(await store.changedAt()).toBe(moment.getTime())
  expect(await store.changedAt()).toBe((await stat(file)).mtimeMs)
})

// What a file may hold with nothing in it doji can read as settings.
const lostTexts: [string, 'json' | 'lists', string][] = [
  ['text that is not JSON', 'json', '{ oops'],
  ['an empty file', 'json', ''],
  ['a list', 'lists', '[1]'],
  ['a bare value', 'lists', 'null'],
  ['an empty object', 'lists', '{ }'],
  ['only a version', 'lists', '{"version":1}'],
  ['watchlists that are no list', 'lists', '{"version":1,"watchlists":{}}'],
  ['no watchlist at all', 'lists', '{"version":1,"watchlists":[]}'],
  ['only a watchlist without an id', 'lists', '{"watchlists":[{"id":""}]}'],
]

test.each(lostTexts)('Should count a file holding %s as one that says nothing about when settings changed', async (_name, _kind, text) => {
  const { store, dir, file } = await makeStore()
  await store.save(DEFAULT_STATE, 1)
  await writeFile(file, text)
  expect(await store.changedAt()).toBeNull()
  expect(await readdir(dir)).toEqual(['state.json'])
})

test('Should count settings that hold the single watchlist of an old doji', async () => {
  const { store, file } = await makeStore()
  await store.save(DEFAULT_STATE, 1)
  await writeFile(file, '{"watchlist":[]}')
  expect(await store.changedAt()).toBe((await stat(file)).mtimeMs)
})

test('Should keep a copy of settings from elsewhere as they came, leaving its own file alone', async () => {
  const { store, dir, file } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  const before = await readFile(file, 'utf8')
  await store.keepCopy('{"symbol":"NVDA","future":1}')
  await store.keepCopy('{"symbol":"TSLA"}')
  expect(await readFile(file, 'utf8')).toBe(before)
  expect((await readdir(dir)).sort()).toEqual(['state.json', 'state.json.bak-2026-11-23-120000', 'state.json.bak-2026-11-23-120000-2'])
  expect(await readFile(join(dir, 'state.json.bak-2026-11-23-120000'), 'utf8')).toBe('{"symbol":"NVDA","future":1}')
  expect(await readFile(join(dir, 'state.json.bak-2026-11-23-120000-2'), 'utf8')).toBe('{"symbol":"TSLA"}')
})

test('Should keep copies from elsewhere before it has settings of its own', async () => {
  const { store, dir } = await makeStore()
  await store.keepCopy('{"symbol":"NVDA"}')
  expect(await readdir(dir)).toEqual(['state.json.bak-2026-11-23-120000'])
})

test('Should count copies from elsewhere with the replaced ones, never against the daily ones', async () => {
  const { store, dir, advanceDays, advanceSeconds } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  advanceDays(1)
  await store.save({ ...DEFAULT_STATE, symbol: 'MSFT' }, 2)
  for (let turn = 0; turn < 12; turn += 1) {
    advanceSeconds(1)
    await store.keepCopy(JSON.stringify({ symbol: `NEW${turn}` }))
  }
  const { daily, replaced, symbolsOf } = await copiesIn(dir)
  expect(daily).toEqual(['state.json.bak-2026-11-24'])
  expect(await symbolsOf(replaced)).toEqual(Array.from({ length: 10 }, (_, index) => `NEW${index + 2}`))
})

test('Should keep the newest replaced copies after the clock goes back, as when summer time ends', async () => {
  const { store, dir, advanceSeconds, replaced: replace } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  let rev = 2
  for (let turn = 0; turn < 11; turn += 1) {
    advanceSeconds(1)
    rev = await replace({ ...DEFAULT_STATE, symbol: `NEW${turn}` }, rev)
  }
  advanceSeconds(-60 * 60)
  for (let turn = 11; turn < 14; turn += 1) {
    advanceSeconds(1)
    rev = await replace({ ...DEFAULT_STATE, symbol: `NEW${turn}` }, rev)
  }
  await store.keepCopy('{"symbol":"THEIRS"}')
  const { daily, replaced, symbolsOf } = await copiesIn(dir)
  expect(await symbolsOf(daily)).toEqual(['KO'])
  expect(await symbolsOf(replaced)).toEqual([...Array.from({ length: 9 }, (_, index) => `NEW${index + 4}`), 'THEIRS'])
})

test('Should give the settings and the time they changed as they stand together, after a save under way', async () => {
  const { store, file } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  const old = new Date('2026-11-20T10:30:00.000Z')
  await utimes(file, old, old)
  const saving = store.save({ ...DEFAULT_STATE, symbol: 'MSFT' }, 2)
  const seen = await store.snapshot()
  await saving
  expect(seen.state).toMatchObject({ symbol: 'MSFT', rev: 3 })
  expect(seen.changedAt).toBe((await stat(file)).mtimeMs)
})

test('Should give the defaults and no time of change while there are no settings', async () => {
  const { store } = await makeStore()
  expect(await store.snapshot()).toEqual({ state: DEFAULT_STATE, doc: { holds: 0, fields: {} }, changedAt: null, lineage: null, lost: false })
})

test.each([
  ['deleted', (file: string) => rm(file)],
  ['broken', (file: string) => writeFile(file, '{ oops')],
  ['emptied', (file: string) => writeFile(file, '{}')],
])('Should give a copy brought over %s settings a revision no page was ever shown', async (_name, lose) => {
  const { store, file, advanceSeconds, replaced } = await makeStore()
  await store.save(DEFAULT_STATE, 1)
  await store.save(DEFAULT_STATE, 2)
  const shown = [1, 2, 3]
  for (let loss = 1; loss <= 2; loss += 1) {
    await lose(file)
    advanceSeconds(1)
    const rev = await replaced({ ...DEFAULT_STATE, symbol: 'NVDA' }, 1)
    expect(rev).toBeGreaterThan(Math.max(...shown))
    for (const held of shown.slice(1)) expect(await store.save(DEFAULT_STATE, held)).toMatchObject({ ok: false })
    expect(await store.save({ ...DEFAULT_STATE, symbol: 'NVDA' }, rev)).toEqual(wrote(rev + 1))
    shown.push(rev, rev + 1)
  }
})

test('Should go on counting up when a copy is brought with the clock set back', async () => {
  const { store, advanceSeconds, replaced } = await makeStore()
  await store.save(DEFAULT_STATE, 1)
  const first = await replaced(DEFAULT_STATE, 2)
  advanceSeconds(-60)
  expect(await replaced(DEFAULT_STATE, first)).toBe(first + 1)
})

test('Should keep the copy of what it replaces when the clock goes back to a day older than every daily copy kept', async () => {
  const { store, dir, advanceDays, replaced } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  for (let day = 0; day < 7; day += 1) {
    advanceDays(1)
    await store.save({ ...DEFAULT_STATE, symbol: `DAY${day}` }, day + 2)
  }
  advanceDays(-10)
  await replaced({ ...DEFAULT_STATE, symbol: 'NVDA' }, 9)
  const { daily, replaced: copies, symbolsOf } = await copiesIn(dir)
  expect(daily).toHaveLength(7)
  expect(await symbolsOf(copies)).toEqual(['DAY6'])
})

test('Should name the copy before an ordinary save by its day, even when a later day has one', async () => {
  const { store, dir, advanceDays } = await makeStore()
  await store.save({ ...DEFAULT_STATE, symbol: 'KO' }, 1)
  advanceDays(2)
  await store.save({ ...DEFAULT_STATE, symbol: 'MSFT' }, 2)
  advanceDays(-1)
  await store.save({ ...DEFAULT_STATE, symbol: 'NVDA' }, 3)
  const { daily, replaced } = await copiesIn(dir)
  expect(daily).toEqual(['state.json.bak-2026-11-24', 'state.json.bak-2026-11-25'])
  expect(replaced).toEqual([])
})

const by = (seq: number, page = 'page-a') => ({ page, seq })

const showing = (symbol: string): AppState => ({ ...DEFAULT_STATE, symbol })

test("Should write a page's newer save over what that page wrote since its base", async () => {
  const { store } = await makeStore()
  expect(await store.save(showing('KO'), 1, by(1))).toEqual(wrote(2))
  expect(await store.save(showing('MSFT'), 1, by(2))).toEqual(wrote(3))
  expect(await store.save(showing('NVDA'), 2, by(4))).toEqual(wrote(4))
  expect(await store.save(showing('TSLA'), 1, by(5))).toEqual(wrote(5))
  expect(await store.read()).toMatchObject({ symbol: 'TSLA', rev: 5 })
})

test.each([1, 2])("Should answer send %i of a page that arrives after its second one without writing it", async (seq) => {
  const { store } = await makeStore()
  await store.save(showing('MSFT'), 1, by(2))
  expect(await store.save(showing('KO'), 1, by(seq))).toEqual({ ok: true, rev: 2, superseded: true })
  expect(await store.read()).toMatchObject({ symbol: 'MSFT', rev: 2 })
})

test.each([
  ['another page', (store: LocalStateFile, rev: number) => store.save(showing('NVDA'), rev, by(1, 'page-b'))],
  ['a save that names no page', (store: LocalStateFile, rev: number) => store.save(showing('NVDA'), rev)],
  ['a copy brought from elsewhere', (store: LocalStateFile, rev: number) => store.replace(docOf(showing('NVDA')), rev)],
])("Should refuse a page's save on an older revision once %s has written", async (_name, write) => {
  const { store } = await makeStore()
  await store.save(showing('KO'), 1, by(1))
  expect(await write(store, 2)).toMatchObject({ ok: true })
  expect(await store.save(showing('MSFT'), 1, by(2))).toEqual({ ok: false, reason: 'conflict' })
  expect(await store.save(showing('MSFT'), 2, by(3))).toEqual({ ok: false, reason: 'conflict' })
  expect((await store.read()).symbol).toBe('NVDA')
})

test("Should go on taking a page's saves after refusing someone else's", async () => {
  const { store } = await makeStore()
  await store.save(showing('KO'), 1, by(1))
  expect(await store.save(showing('NVDA'), 1, by(1, 'page-b'))).toEqual({ ok: false, reason: 'conflict' })
  expect(await store.save(showing('MSFT'), 1, by(2))).toEqual(wrote(3))
})

test.each([
  ['older than the first the page wrote in a row', 2],
  ['that nobody has been given yet', 9],
])('Should refuse a save on a revision %s', async (_name, base) => {
  const { store } = await makeStore()
  await store.save(showing('KO'), 1)
  await store.save(showing('KO'), 2)
  await store.save(showing('MSFT'), 3, by(1))
  expect(await store.save(showing('NVDA'), base, by(2))).toEqual({ ok: false, reason: 'conflict' })
  expect((await store.read()).symbol).toBe('MSFT')
})

test("Should refuse a page's save once the settings it wrote are gone", async () => {
  const { store, file } = await makeStore()
  await store.save(showing('KO'), 1)
  await store.save(showing('MSFT'), 2, by(1))
  await rm(file)
  expect(await store.save(showing('NVDA'), 2, by(2))).toEqual({ ok: false, reason: 'conflict' })
})

test("Should refuse a page's save when someone else wrote its revision again after the settings were lost", async () => {
  const { store, file } = await makeStore()
  await store.save(showing('KO'), 1, by(1))
  await rm(file)
  await store.save(showing('NVDA'), 1)
  expect(await store.save(showing('MSFT'), 1, by(2))).toEqual({ ok: false, reason: 'conflict' })
  expect(await store.read()).toMatchObject({ symbol: 'NVDA', rev: 2 })
})

test("Should refuse a page's older save once the file was changed from outside doji", async () => {
  const { store, file } = await makeStore()
  await store.save(showing('KO'), 1, by(1))
  await writeFile(file, JSON.stringify({ ...showing('NVDA'), rev: 7 }))
  expect(await store.save(showing('MSFT'), 1, by(2))).toEqual({ ok: false, reason: 'conflict' })
  expect(await store.read()).toMatchObject({ symbol: 'NVDA', rev: 7 })
})

test('Should expect the revision on disk again after a restart', async () => {
  const { store, dir } = await makeStore()
  await store.save(showing('KO'), 1, by(1))
  const restarted = createStateStore(createNodeFiles(dir), () => new Date())
  expect(await restarted.save(showing('MSFT'), 1, by(2))).toEqual({ ok: false, reason: 'conflict' })
})

const lineageIn = async (file: string): Promise<unknown> => (JSON.parse(await readFile(file, 'utf8')) as { lineage?: unknown }).lineage

test('Should keep one lineage through the writes over its settings', async () => {
  const { store, file } = await makeStore()
  const first = await store.save(showing('KO'), 1)
  const started = await lineageIn(file)
  expect(started).toMatch(/\S/)
  expect(first).toEqual({ ok: true, rev: 2, lineage: started })
  expect(await store.save(showing('MSFT'), 2)).toMatchObject({ lineage: started })
  expect(await store.replace(docOf(showing('NVDA')), 3)).toMatchObject({ lineage: started })
  expect(await lineageIn(file)).toBe(started)
})

test('Should start no lineage over settings written before there were any', async () => {
  const { store, file } = await makeStore()
  await store.save(showing('KO'), 1)
  await writeFile(file, JSON.stringify({ ...showing('KO'), rev: 5 }))
  expect((await store.snapshot()).lineage).toBe('')
  expect(await store.save(showing('MSFT'), 5)).toEqual({ ok: true, rev: 6, lineage: '' })
  expect(await lineageIn(file)).toBe('')
})

test.each([
  ['deleted', (file: string) => rm(file)],
  ['broken', (file: string) => writeFile(file, '{ oops')],
  ['emptied', (file: string) => writeFile(file, '{}')],
  ['watchlist-less', (file: string) => writeFile(file, '{"version":1,"watchlists":[],"lineage":"left"}')],
])('Should start another lineage when saving or copying over %s settings', async (name, lose) => {
  // A save writes only where there is no file: one that holds nothing doji can read is left as it is.
  for (const write of name === 'deleted' ? (['save', 'replace'] as const) : (['replace'] as const)) {
    const { store, file } = await makeStore()
    await store.save(showing('KO'), 1)
    const before = await lineageIn(file)
    await lose(file)
    const outcome = await (write === 'save' ? store.save(showing('MSFT'), 1) : store.replace(docOf(showing('MSFT')), 1))
    const after = await lineageIn(file)
    expect(after).toMatch(/\S/)
    expect([before, 'left']).not.toContain(after)
    expect(outcome).toMatchObject({ ok: true, lineage: after })
  }
})

test('Should give the lineage together with the settings, and show it nowhere else', async () => {
  const { store, file } = await makeStore()
  await store.save(showing('KO'), 1)
  const seen = await store.snapshot()
  expect(seen.lineage).toBe(await lineageIn(file))
  expect(seen.state).not.toHaveProperty('lineage')
  expect(await store.read()).not.toHaveProperty('lineage')
  await writeFile(file, '{}')
  expect((await store.snapshot()).lineage).toBeNull()
})

const fileIn = async (file: string): Promise<Record<string, unknown>> => JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>

// A file as doji signs it, changed as an edit by hand would.
const editByHand = async (file: string, change: (raw: Record<string, unknown>) => unknown): Promise<string> => {
  const text = JSON.stringify(change(await fileIn(file)))
  await writeFile(file, text)
  return text
}

test('Should keep the fields it does not know through a save and a copy brought from elsewhere', async () => {
  const { store, file, replaced } = await makeStore()
  await store.save(showing('KO'), 1)
  await editByHand(file, (raw) => ({ ...raw, future: { a: 1 } }))
  await store.save(showing('MSFT'), 2)
  expect(await fileIn(file)).toMatchObject({ symbol: 'MSFT', future: { a: 1 }, doji: { holds: STATE_FORMAT } })
  const rev = await replaced(showing('NVDA'), 3)
  expect(await fileIn(file)).toMatchObject({ symbol: 'NVDA', future: { a: 1 } })
  await store.replace(docOf({ ...showing('TSLA'), other: 2 }), rev)
  expect(await fileIn(file)).toMatchObject({ symbol: 'TSLA', future: { a: 1 }, other: 2 })
  expect(await store.read()).not.toHaveProperty('future')
})

test.each(['dracula', 'catppuccin', 'oneDarkPro', 'tokyoNight', 'gruvbox', 'nord', 'solarized'] as const)('Should save the %s theme and read it back', async (theme) => {
  const { store, file } = await makeStore()
  await store.save({ ...showing('KO'), theme }, 1)
  expect((await fileIn(file)).theme).toBe(theme)
  expect((await store.read()).theme).toBe(theme)
})

test('Should open a state.json of an earlier doji that still holds the market ticker, and keep it in the file', async () => {
  const { store, file } = await makeStore()
  const ticker = { visible: true, items: [{ symbol: '^GSPC', name: 'S&P 500' }] }
  await store.save(showing('KO'), 1)
  await editByHand(file, (raw) => ({ ...raw, ticker, doji: { holds: 2 } }))
  const read = await store.read()
  expect(read.symbol).toBe('KO')
  expect(read).not.toHaveProperty('ticker')
  await store.save(showing('MSFT'), read.rev)
  expect(await fileIn(file)).toMatchObject({ ticker, doji: { holds: STATE_FORMAT } })
})

test('Should keep newer content through an edit of this doji', async () => {
  const { store, file } = await makeStore()
  const line = { id: 'a', kind: 'hline', pane: 'price', timeframe: 'D', value: 1, color: '#FFFFFF', width: 2, pricedAt: '2026-11-01' }
  const spiral = { id: 'z', kind: 'spiral', pane: 'price' }
  await store.replace({ holds: STATE_FORMAT + 1, fields: { ...showing('KO'), theme: 'neon', lines: { KO: [{ ...line, shadow: 3 }, spiral] } } }, 1)
  const read = await store.read()
  expect(read).toMatchObject({ theme: 'doji', lines: { KO: [{ id: 'a' }] } })
  await store.save({ ...read, symbol: 'MSFT' }, read.rev)
  expect(await fileIn(file)).toMatchObject({ symbol: 'MSFT', theme: 'neon', lines: { KO: [{ ...line, shadow: 3 }, spiral] }, doji: { holds: STATE_FORMAT + 1 } })
  const next = await store.read()
  await store.save({ ...next, theme: 'light', lines: {} }, next.rev)
  expect(await fileIn(file)).toMatchObject({ theme: 'light', lines: { KO: [spiral] } })
})

test('Should go on saying that a file may hold newer content when a copy with none is brought over it', async () => {
  const { store, file } = await makeStore()
  await store.replace({ holds: STATE_FORMAT + 1, fields: { ...showing('KO'), future: 1 } }, 1)
  const read = await store.read()
  await store.replace(docOf(showing('MSFT')), read.rev)
  expect(await fileIn(file)).toMatchObject({ symbol: 'MSFT', future: 1, doji: { holds: STATE_FORMAT + 1 } })
})

test('Should say what the file states, apart from what it reads', async () => {
  const { store, file } = await makeStore()
  await store.save(showing('KO'), 1)
  await writeFile(file, JSON.stringify({ watchlists: DEFAULT_STATE.watchlists, symbol: 'KO', future: 1, rev: 4 }))
  const seen = await store.snapshot()
  expect(seen.doc).toEqual({ holds: 0, fields: { watchlists: DEFAULT_STATE.watchlists, symbol: 'KO', future: 1 } })
  expect(seen.state).toMatchObject({ symbol: 'KO', theme: 'doji', rev: 4 })
})

// The id of what is wrong with the file, as an answer to it names it.
const problemIn = (store: LocalStateFile): Promise<string> =>
  store.read().then(
    () => {
      throw new Error('the file was read')
    },
    (error: unknown) => (error as { problem: { id: string } }).problem.id,
  )

const damages: [string, (raw: Record<string, unknown>) => unknown][] = [
  ['drawings it cannot read', (raw) => ({ ...raw, lines: 'oops' })],
  ['a setting gone', ({ notes: _notes, ...raw }) => raw],
  ['no watchlist it can read', (raw) => ({ ...raw, watchlists: 'oops' })],
]

test.each(damages)('Should copy aside a file with %s only once told to go on, and take another lineage', async (_name, damage) => {
  const { store, dir, file } = await makeStore()
  await store.save({ ...showing('KO'), notes: { KO: 'n' } }, 1)
  const before = await lineageIn(file)
  const edited = await editByHand(file, damage)
  await expect(store.save(showing('MSFT'), 2)).rejects.toThrow()
  expect(await readdir(dir)).toEqual(['state.json'])
  expect(await store.repair(await problemIn(store))).toBe(true)
  expect(await store.save(showing('MSFT'), (await store.read()).rev)).toMatchObject({ ok: true })
  expect(await lineageIn(file)).not.toBe(before)
  const copies = (await readdir(dir)).filter((name) => name.includes('.bak-'))
  expect(copies).toEqual(['state.json.bak-2026-11-23-120000'])
  expect(await readFile(join(dir, copies[0]), 'utf8')).toBe(edited)
})

test.each(damages.slice(0, 2))('Should write again what it can read of a file with %s once told to, keeping a copy', async (_name, damage) => {
  const { store, dir, file, broughtAt, advanceSeconds } = await makeStore()
  await store.save({ ...showing('KO'), notes: { KO: 'n' } }, 1)
  const before = await lineageIn(file)
  const edited = await editByHand(file, (raw) => ({ ...(damage(raw) as object), future: 1 }))
  advanceSeconds(1)
  // A look leaves it alone, however many there are.
  await expect(store.snapshot()).rejects.toMatchObject({ problem: { kind: 'parts' } })
  await expect(store.snapshot()).rejects.toMatchObject({ problem: { kind: 'parts' } })
  expect(await readFile(file, 'utf8')).toBe(edited)
  expect(await readdir(dir)).toEqual(['state.json'])
  expect(await store.repair(await problemIn(store))).toBe(true)
  const seen = await store.snapshot()
  expect(seen.lineage).toMatch(/\S/)
  expect(seen.lineage).not.toBe(before)
  expect(seen.state).toMatchObject({ symbol: 'KO', rev: broughtAt() })
  expect(seen.state.lines).toEqual({})
  expect(seen.doc.fields.future).toBe(1)
  expect(seen.lost).toBe(false)
  expect(await fileIn(file)).toMatchObject({ future: 1, notes: expect.any(Object) })
  expect((await fileIn(file)).lines).toEqual({})
  const copies = (await readdir(dir)).filter((name) => name.includes('.bak-'))
  expect(await Promise.all(copies.map((name) => readFile(join(dir, name), 'utf8')))).toEqual([edited])
  expect(await store.snapshot()).toEqual(seen)
  expect((await readdir(dir)).filter((name) => name.includes('.bak-'))).toHaveLength(1)
})

test('Should keep a timed copy of a value it cannot read inside a drawing before a save drops it', async () => {
  const { store, dir, file } = await makeStore()
  const lines = normalizeState({ lines: { KO: [{ kind: 'hline', id: 'h', pane: 'price', value: 60, alert: true }] } }).lines
  await store.save({ ...showing('KO'), lines }, 1)
  const edited = await editByHand(file, (raw) => ({ ...raw, lines: { KO: [{ ...lines.KO[0], alert: 'true' }] } }))
  await expect(store.save(showing('MSFT'), 2)).rejects.toMatchObject({ problem: { kind: 'parts', parts: ['lines'] } })
  expect(await store.repair(await problemIn(store))).toBe(true)
  const copies = (await readdir(dir)).filter((name) => name.includes('.bak-'))
  expect(copies).toEqual(['state.json.bak-2026-11-23-120000'])
  expect(await readFile(join(dir, copies[0]), 'utf8')).toBe(edited)
})

test('Should leave alone a file it can read in full, and one that holds no settings', async () => {
  const { store, dir, file } = await makeStore()
  await store.save(showing('KO'), 1)
  const whole = await readFile(file, 'utf8')
  await store.snapshot()
  expect(await readFile(file, 'utf8')).toBe(whole)
  await writeFile(file, '{"version":1,"watchlists":"oops"}')
  await store.snapshot()
  expect(await readFile(file, 'utf8')).toBe('{"version":1,"watchlists":"oops"}')
  expect(await readdir(dir)).toEqual(['state.json'])
})

type Odd = { kind: 'json' | 'lists' | 'parts'; parts: string[]; spoil: (file: string) => Promise<string> }

const written = (kind: 'json' | 'lists', text: string): Odd => ({
  kind,
  parts: [],
  spoil: async (file) => {
    await writeFile(file, text)
    return text
  },
})

const edited = (kind: 'lists' | 'parts', parts: string[], damage: (typeof damages)[number]): Odd => ({
  kind,
  parts,
  spoil: (file) => editByHand(file, damage[1]),
})

const lostFiles: [string, Odd][] = [
  ...lostTexts.map(([name, kind, text]): [string, Odd] => [name, written(kind, text)]),
  ['settings with no watchlist it can read', edited('lists', [], damages[2])],
]

const partialFiles: [string, Odd][] = [
  ['settings with drawings it cannot read', edited('parts', ['lines'], damages[0])],
  ['settings with a setting gone', edited('parts', ['notes'], damages[1])],
]

// Settings with a copy for the day already made.
const withDailyCopy = async () => {
  const made = await makeStore()
  await made.store.save({ ...showing('KO'), notes: { KO: 'n' } }, 1)
  made.advanceDays(1)
  await made.store.save({ ...showing('KO'), notes: { KO: 'n' } }, 2)
  return made
}

const DAILY = 'state.json.bak-2026-11-24'

const revIn = (text: string): number => {
  try {
    return (JSON.parse(text) as { rev?: number } | null)?.rev ?? 1
  } catch {
    return 1
  }
}

test.each([...lostFiles, ...partialFiles])('Should refuse to read a file holding %s, and leave it as it is', async (_name, odd) => {
  const { store, dir, file } = await withDailyCopy()
  const text = await odd.spoil(file)
  for (let look = 0; look < 3; look += 1) {
    await expect(store.read()).rejects.toMatchObject({ problem: { kind: odd.kind, parts: odd.parts } })
  }
  expect(await readFile(file, 'utf8')).toBe(text)
  expect((await readdir(dir)).sort()).toEqual(['state.json', DAILY])
})

test.each([...lostFiles, ...partialFiles])('Should refuse a save over a file holding %s and write nothing', async (_name, odd) => {
  const { store, dir, file } = await withDailyCopy()
  const text = await odd.spoil(file)
  for (const by of [undefined, { page: 'page-a', seq: 1 }]) {
    await expect(store.save(showing('MSFT'), revIn(text), by)).rejects.toMatchObject({ problem: { kind: odd.kind, parts: odd.parts } })
  }
  expect(await readFile(file, 'utf8')).toBe(text)
  expect((await readdir(dir)).sort()).toEqual(['state.json', DAILY])
})

test.each(partialFiles)('Should refuse a copy from elsewhere over a file holding %s', async (_name, odd) => {
  const { store, dir, file } = await withDailyCopy()
  const text = await odd.spoil(file)
  await expect(store.replace(docOf(showing('NVDA')), revIn(text))).rejects.toMatchObject({ problem: { kind: 'parts' } })
  expect(await readFile(file, 'utf8')).toBe(text)
  expect((await readdir(dir)).sort()).toEqual(['state.json', DAILY])
})

test.each(lostFiles)('Should keep a timed copy of a file holding %s before a copy from elsewhere takes its place', async (_name, odd) => {
  for (const daily of [false, true]) {
    const { store, dir, file } = daily ? await withDailyCopy() : await makeStore()
    if (!daily) await store.save({ ...showing('KO'), notes: { KO: 'n' } }, 1)
    const text = await odd.spoil(file)
    expect(await store.replace(docOf(showing('NVDA')), revIn(text))).toMatchObject({ ok: true })
    const timed = `state.json.bak-2026-11-${daily ? 24 : 23}-120000`
    expect((await readdir(dir)).sort()).toEqual(['state.json', ...(daily ? [DAILY] : []), timed])
    expect(await readFile(join(dir, timed), 'utf8')).toBe(text)
    expect(await store.read()).toMatchObject({ symbol: 'NVDA' })
  }
})

test.each(partialFiles)('Should give what it can read of a file holding %s with what is wrong with it', async (_name, odd) => {
  const { store, file } = await withDailyCopy()
  await odd.spoil(file)
  const error: unknown = await store.read().catch((thrown: unknown) => thrown)
  expect(isUnreadableState(error) && error.readable).toMatchObject({ symbol: 'KO', rev: 3 })
})

test.each(lostFiles)('Should give nothing to read of a file holding %s', async (_name, odd) => {
  const { store, file } = await withDailyCopy()
  await odd.spoil(file)
  const error: unknown = await store.read().catch((thrown: unknown) => thrown)
  expect(isUnreadableState(error) && error.readable).toBeNull()
})

test.each(lostFiles)('Should give a look the defaults for a file holding %s, and say it is lost', async (_name, odd) => {
  const { store, file } = await withDailyCopy()
  await odd.spoil(file)
  expect(await store.snapshot()).toMatchObject({ changedAt: null, lineage: null, lost: true })
})

test('Should read a file again once it is corrected by hand, with its lineage', async () => {
  const { store, dir, file } = await makeStore()
  await store.save({ ...showing('KO'), notes: { KO: 'n' } }, 1)
  const whole = await readFile(file, 'utf8')
  const lineage = await lineageIn(file)
  await writeFile(file, '{ oops')
  await expect(store.read()).rejects.toThrow()
  await writeFile(file, whole)
  expect(await store.read()).toMatchObject({ symbol: 'KO', rev: 2 })
  expect(await store.snapshot()).toMatchObject({ lineage, lost: false })
  expect(await store.save(showing('MSFT'), 2)).toMatchObject({ ok: true, lineage })
  expect(await readdir(dir)).toEqual(['state.json'])
})

test.each(lostFiles)('Should start over from a file holding %s once told to, keeping it', async (_name, odd) => {
  const { store, dir, file, broughtAt } = await withDailyCopy()
  const text = await odd.spoil(file)
  expect(await store.repair(await problemIn(store))).toBe(true)
  expect((await readdir(dir)).sort()).toEqual([DAILY, `${DAILY}-120000`])
  expect(await readFile(join(dir, `${DAILY}-120000`), 'utf8')).toBe(text)
  expect(await store.read()).toEqual({ ...DEFAULT_STATE, rev: broughtAt() })
  expect(await store.snapshot()).toMatchObject({ state: { rev: broughtAt() }, changedAt: null, lineage: null, lost: false })
})

test("Should refuse a page's save once the file it wrote was started over", async () => {
  const { store, file } = await makeStore()
  await store.save(showing('KO'), 1, by(1))
  await writeFile(file, '{ oops')
  await store.repair(await problemIn(store))
  expect(await store.save(showing('MSFT'), 2, by(2))).toEqual({ ok: false, reason: 'conflict' })
})

test.each([...lostFiles, ...partialFiles])('Should do nothing for an answer to another problem than that of %s', async (_name, odd) => {
  const { store, dir, file } = await withDailyCopy()
  const text = await odd.spoil(file)
  expect(await store.repair('another')).toBe(false)
  expect(await readFile(file, 'utf8')).toBe(text)
  expect((await readdir(dir)).sort()).toEqual(['state.json', DAILY])
})

test('Should take an answer about the text it was given for, not about a later one', async () => {
  const { store, file } = await makeStore()
  await store.save(showing('KO'), 1)
  await writeFile(file, '{ oops')
  const shown = await problemIn(store)
  await writeFile(file, '{ oops, again')
  expect(await store.repair(shown)).toBe(false)
  expect(await readFile(file, 'utf8')).toBe('{ oops, again')
})

test('Should write nothing when told to go on with a file that is already right, or gone', async () => {
  const { store, dir, file } = await makeStore()
  await store.save(showing('KO'), 1)
  const whole = await readFile(file, 'utf8')
  expect(await store.repair('stale')).toBe(true)
  expect(await readFile(file, 'utf8')).toBe(whole)
  expect(await readdir(dir)).toEqual(['state.json'])
  await rm(file)
  expect(await store.repair('stale')).toBe(true)
  expect(await readdir(dir)).toEqual([])
})

test.each([...lostFiles.slice(0, 1), ...partialFiles])('Should change nothing of a file holding %s when its copy cannot be made', async (_name, odd) => {
  const dir = await mkdtemp(join(tmpdir(), 'doji-state-'))
  const files = createNodeFiles(dir)
  const full = { disk: false }
  const store = createStateStore(
    { ...files, copy: (from, to) => (full.disk ? Promise.reject(new Error('disk full')) : files.copy(from, to)) },
    () => new Date(2026, 10, 23, 12, 0, 0),
  )
  await store.save({ ...showing('KO'), notes: { KO: 'n' } }, 1)
  const file = join(dir, 'state.json')
  const text = await odd.spoil(file)
  const id = await problemIn(store)
  full.disk = true
  await expect(store.repair(id)).rejects.toThrow('disk full')
  if (odd.kind !== 'parts') await expect(store.replace(docOf(showing('NVDA')), 1)).rejects.toThrow('disk full')
  expect(await readFile(file, 'utf8')).toBe(text)
  expect(await readdir(dir)).toEqual(['state.json'])
})

test.each([
  ['is not JSON', '{ oops'],
  ['has no watchlist and no revision', '{"watchlists":[]}'],
])('Should start over from a file that %s on a revision no page was ever shown', async (_name, text) => {
  const { store, file } = await makeStore()
  await store.save(showing('KO'), 1)
  await store.save(showing('KO'), 2)
  const shown = [1, 2, 3]
  await writeFile(file, text)
  await store.repair(await problemIn(store))
  const { rev } = await store.read()
  expect(rev).toBeGreaterThan(Math.max(...shown))
  // A change a page still held, whichever revision it was made on, goes nowhere.
  for (const held of shown) expect(await store.save(showing('MSFT'), held, by(held, `page-${held}`))).toEqual({ ok: false, reason: 'conflict' })
  expect(await store.save(showing('NVDA'), rev)).toEqual(wrote(rev + 1))
  // The settings written since count on from there, and a file removed by hand reads as any computer without one.
  await rm(file)
  expect((await store.read()).rev).toBe(1)
})

test('Should bring a copy over settings started over on a later revision still', async () => {
  const { store, file, broughtAt, replaced } = await makeStore()
  await store.save(showing('KO'), 1)
  await writeFile(file, '{ oops')
  await store.repair(await problemIn(store))
  expect((await store.snapshot()).state.rev).toBe(broughtAt())
  expect(await replaced(showing('NVDA'), broughtAt())).toBe(broughtAt() + 1)
})

test.each([
  ['corrected', (file: string, whole: string) => writeFile(file, whole)],
  // Under the same revision, so that only which file it is tells them apart.
  ['changed into another that cannot be read', (file: string) => writeFile(file, '{"watchlists":[],"rev":2,"more":1}')],
  ['removed', (file: string) => rm(file)],
])('Should not bring a copy over a lost file that has since been %s', async (_name, change) => {
  const { store, file, dir } = await makeStore()
  await store.save(showing('KO'), 1)
  const whole = await readFile(file, 'utf8')
  await writeFile(file, '{"watchlists":[],"rev":2}')
  const seen = await store.snapshot()
  await change(file, whole)
  const left = await readFile(file, 'utf8').catch(() => null)
  expect(await store.replace(docOf(showing('NVDA')), seen.state.rev, seen.lostId)).toEqual({ ok: false, reason: 'conflict' })
  expect(await readFile(file, 'utf8').catch(() => null)).toBe(left)
  expect((await readdir(dir)).filter((name) => name.includes('.bak-'))).toEqual([])
})

test('Should bring a copy over the lost file that was looked at', async () => {
  const { store, file } = await makeStore()
  await store.save(showing('KO'), 1)
  await writeFile(file, '{}')
  const seen = await store.snapshot()
  expect(seen.lostId).toMatch(/\S/)
  expect(await store.replace(docOf(showing('NVDA')), seen.state.rev, seen.lostId)).toMatchObject({ ok: true })
  expect((await store.snapshot()).lostId).toBeUndefined()
})

const ALERT: AlertEvent = { id: 'a1', symbol: 'KO', level: 60, price: 59, direction: 'down', at: '2026-11-23T12:00:00.000Z', text: null }
const TOLD: AlertEvent = { ...ALERT, told: true }

const withAlerts = (over: Partial<AppState> = {}): AppState => ({ ...DEFAULT_STATE, alertHistory: [ALERT], ...over })

const first = (history: AlertEvent[]) => history[0]

test('Should write a receipt without moving the revision, the lineage or the day, and keeping no copy', async () => {
  const { store, dir, file, advanceDays } = await makeStore()
  await store.save(withAlerts({ symbol: 'KO' }), 1)
  const before = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>
  advanceDays(1)
  expect(await store.receipt(first)).toBe(true)
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ ...before, alertHistory: [TOLD] })
  expect(await readdir(dir)).toEqual(['state.json'])
  // The day's copy is still made by the first change of it.
  await store.save(withAlerts({ symbol: 'MSFT' }), 2)
  expect((await readdir(dir)).sort()).toEqual(['state.json', 'state.json.bak-2026-11-24'])
})

test.each([
  ['no record is picked', () => undefined],
  ['the record already has one', (history: AlertEvent[]) => history[1]],
])('Should write no receipt when %s', async (_name, pick) => {
  const { store, file } = await makeStore()
  await store.save(withAlerts({ alertHistory: [ALERT, { ...TOLD, id: 'a2' }] }), 1)
  const before = await readFile(file, 'utf8')
  expect(await store.receipt(pick)).toBe(false)
  expect(await readFile(file, 'utf8')).toBe(before)
})

test.each([
  ['there is no file', null],
  ['the file is not settings', '{"alertHistory":'],
])('Should write no receipt when %s', async (_name, text) => {
  const { store, dir, file } = await makeStore()
  await mkdir(dir, { recursive: true })
  if (text !== null) await writeFile(file, text)
  expect(await store.receipt(first)).toBe(false)
  expect(await readdir(dir)).toEqual(text === null ? [] : ['state.json'])
})

test('Should accept the save of a page that has not seen a receipt, and keep it', async () => {
  const { store } = await makeStore()
  await store.save(withAlerts(), 1)
  await store.receipt(first)
  expect(await store.save(withAlerts({ symbol: 'MSFT' }), 2)).toEqual(wrote(3))
  expect(await store.read()).toMatchObject({ symbol: 'MSFT', alertHistory: [TOLD] })
  // Clearing the history still takes the alert, and its receipt with it.
  await store.save(withAlerts({ alertHistory: [] }), 3)
  expect((await store.read()).alertHistory).toEqual([])
})

test.each([
  ['with a receipt', [ALERT], [TOLD]],
  ['without the receipt there is here', [TOLD], [ALERT]],
])('Should leave the revision when what is brought differs only by a record %s', async (_name, here, brought) => {
  const { store, dir, file } = await makeStore()
  await store.save(withAlerts({ alertHistory: here }), 1)
  const lineage = await lineageIn(file)
  expect(await store.replace(docOf(withAlerts({ alertHistory: brought })), 2)).toEqual({ ok: true, rev: 2, lineage, quiet: true })
  expect(await store.read()).toMatchObject({ rev: 2, alertHistory: [TOLD] })
  expect(await readdir(dir)).toEqual(['state.json'])
})

test('Should move the revision when what is brought differs in more than receipts, and keep the receipts', async () => {
  const { store, dir, broughtAt } = await makeStore()
  await store.save(withAlerts({ alertHistory: [TOLD] }), 1)
  expect(await store.replace(docOf(withAlerts({ symbol: 'NVDA' })), 2)).toEqual(wrote(broughtAt()))
  expect(await store.read()).toMatchObject({ symbol: 'NVDA', alertHistory: [TOLD] })
  expect(await readdir(dir)).toHaveLength(2)
})
