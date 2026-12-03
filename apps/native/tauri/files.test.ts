import { expect, test } from 'vitest'
import { createTauriFiles } from './files'
import type { Invoke } from './failure'

type Call = { command: string; args: Record<string, unknown> | undefined }

const withAnswers = (answers: Record<string, unknown>) => {
  const calls: Call[] = []
  const invoke: Invoke = async <Result>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args })
    const answer = answers[command]
    if (answer instanceof Error) throw answer
    if (typeof answer === 'function') return answer(args) as Result
    return answer as Result
  }
  return { invoke, calls }
}

const failure = (kind: string, message = 'it failed') => Object.assign(new Error(message), { kind })

const rejection = (kind: string, message = 'it failed') => () => {
  throw { kind, message }
}

const bufferOf = (...bytes: number[]): ArrayBuffer => new Uint8Array(bytes).buffer

test('Should read nothing for a file that is missing', async () => {
  const { invoke } = withAnswers({ files_read: rejection('missing', 'state.json does not exist') })
  const files = createTauriFiles(invoke)
  expect(await files.readText('state.json')).toBeNull()
  expect(await files.readBytes('state.json')).toBeNull()
})

test('Should read the text and the bytes of a file', async () => {
  const { invoke, calls } = withAnswers({ files_read: () => bufferOf(0xc3, 0xa9, 0x41) })
  const files = createTauriFiles(invoke)
  expect(await files.readText('cache/a.json')).toBe('éA')
  expect(await files.readBytes('cache/a.json')).toEqual(new Uint8Array([0xc3, 0xa9, 0x41]))
  expect(calls).toEqual(Array(2).fill({ command: 'files_read', args: { name: 'cache/a.json' } }))
})

test('Should send text as text and bytes as bytes', async () => {
  const { invoke, calls } = withAnswers({ files_write: undefined })
  const files = createTauriFiles(invoke)
  await files.write('state.json', '{"a":1}', { flushed: true })
  await files.write('logos/a.png', new Uint8Array([0, 255, 7]), { flushed: false })
  expect(calls.map(({ args }) => args?.content)).toEqual(['{"a":1}', [0, 255, 7]])
})

test('Should pass on whether a write must be flushed', async () => {
  const { invoke, calls } = withAnswers({ files_write: undefined })
  const files = createTauriFiles(invoke)
  await files.write('state.json', 'a', { flushed: true })
  await files.write('cache.json', 'b', { flushed: false })
  expect(calls.map(({ args }) => [args?.name, args?.flushed])).toEqual([
    ['state.json', true],
    ['cache.json', false],
  ])
})

test('Should pass on the rest of the commands with their names', async () => {
  const { invoke, calls } = withAnswers({ files_copy: undefined, files_remove: undefined, files_list: ['a'], files_changed_at: 12.5 })
  const files = createTauriFiles(invoke)
  await files.copy('a', 'b')
  await files.remove('a')
  expect(await files.list('')).toEqual(['a'])
  expect(await files.changedAt('a')).toBe(12.5)
  expect(calls).toEqual([
    { command: 'files_copy', args: { from: 'a', to: 'b' } },
    { command: 'files_remove', args: { name: 'a' } },
    { command: 'files_list', args: { folder: '' } },
    { command: 'files_changed_at', args: { name: 'a' } },
  ])
})

test('Should pass on any other failure as an error', async () => {
  const { invoke } = withAnswers({
    files_read: rejection('failed', 'disk full'),
    files_write: rejection('refused', 'not a name'),
    files_copy: rejection('missing', 'a does not exist'),
  })
  const files = createTauriFiles(invoke)
  const error = await files.readText('a').catch((found: unknown) => found)
  expect(error).toBeInstanceOf(Error)
  expect(error).toMatchObject({ message: 'disk full', kind: 'failed' })
  await expect(files.write('..', 'a', { flushed: false })).rejects.toMatchObject({ message: 'not a name', kind: 'refused' })
  await expect(files.copy('a', 'b')).rejects.toBeInstanceOf(Error)
})

test('Should keep an error that is one already', async () => {
  const { invoke } = withAnswers({ files_list: failure('failed', 'boom') })
  await expect(createTauriFiles(invoke).list('')).rejects.toMatchObject({ message: 'boom', kind: 'failed' })
})
