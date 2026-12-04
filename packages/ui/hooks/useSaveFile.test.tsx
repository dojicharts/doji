import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { DojiProvider } from '../api/DojiContext'
import type { DesktopApi } from '../api/client'
import { createHttpClient } from '../api/httpClient'
import { useSaveFile } from './useSaveFile'

const capture = () => {
  const blobs: Blob[] = []
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: (blob: Blob) => {
        blobs.push(blob)
        return `blob:doji/${blobs.length}`
      },
      revokeObjectURL: () => undefined,
    }),
  )
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  const links = () => (click.mock.contexts as HTMLAnchorElement[]).map((link) => link.download)
  return { blobs, click, links }
}

const mount = (saveFile?: DesktopApi['saveFile']) => {
  const desktop: DesktopApi | undefined = saveFile && { startAtLogin: { get: async () => false, set: async (on) => on }, menuTexts: async () => undefined, saveFile }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DojiProvider value={{ ...createHttpClient(), desktop }}>{children}</DojiProvider>
  )
  return renderHook(() => useSaveFile(), { wrapper }).result.current
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('Should hand the file to the desktop app when there is one, without asking the browser to download it', () => {
  const { click } = capture()
  const saveFile = vi.fn(async () => true)
  const blob = new Blob(['hola'])
  mount(saveFile).saveBlob(blob, 'nota.txt')
  expect(saveFile).toHaveBeenCalledExactlyOnceWith('nota.txt', blob)
  expect(click).not.toHaveBeenCalled()
})

test('Should download through the browser when there is no desktop app', () => {
  const { blobs, links } = capture()
  const blob = new Blob(['hola'])
  mount().saveBlob(blob, 'nota.txt')
  expect(blobs).toEqual([blob])
  expect(links()).toEqual(['nota.txt'])
})

test('Should save text as a JSON file', async () => {
  const { blobs, links } = capture()
  mount().saveText('{"a":1}', 'datos.json')
  expect(links()).toEqual(['datos.json'])
  expect(blobs[0].type).toBe('application/json')
  expect(await blobs[0].text()).toBe('{"a":1}')
})

test('Should save other text with the type it is given', async () => {
  const { blobs } = capture()
  mount().saveText('Symbol\nAAPL\n', 'lista.csv', 'text/csv')
  expect(blobs[0].type).toBe('text/csv')
})

test('Should give the desktop app the text as a file', async () => {
  const saveFile = vi.fn(async (_name: string, _file: Blob) => true)
  mount(saveFile).saveText('Symbol\n', 'lista.csv', 'text/csv')
  expect(saveFile.mock.calls[0][0]).toBe('lista.csv')
  expect(saveFile.mock.calls[0][1].type).toBe('text/csv')
  expect(await saveFile.mock.calls[0][1].text()).toBe('Symbol\n')
})

test('Should not throw when the desktop app fails to save, and should log it', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const failure = new Error('disk full')
  const saveFile = vi.fn(async () => Promise.reject(failure))
  expect(() => mount(saveFile).saveBlob(new Blob(['x']), 'nota.txt')).not.toThrow()
  await vi.waitFor(() => expect(logged).toHaveBeenCalledWith('Could not save', 'nota.txt', failure))
})
