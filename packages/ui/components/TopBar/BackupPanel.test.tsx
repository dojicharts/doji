import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { BACKUP_SOURCES, type BackupSourceId, type BackupStatus } from '../../../shared/backupSources'
import type { BackupApi } from '../../api/client'
import { renderWithTheme } from '../../test/render'
import { declared } from '../../test/styleRules'
import { BackupPanel } from './BackupPanel'

const fakeApi = (...configured: BackupSourceId[]): BackupApi & { saved: [BackupSourceId, string][] } => {
  const set = new Set(configured)
  const saved: [BackupSourceId, string][] = []
  const status = (): BackupStatus => ({ sources: BACKUP_SOURCES.map((source) => ({ ...source, configured: set.has(source.id) })) })
  return {
    saved,
    status: async () => status(),
    save: vi.fn(async (source: BackupSourceId, key: string) => {
      if (key === 'bad') throw Object.assign(new Error('invalid_key'), { code: 'invalid_key' })
      saved.push([source, key])
      set.add(source)
      return status()
    }),
    remove: vi.fn(async (source: BackupSourceId) => {
      set.delete(source)
      return status()
    }),
  }
}

test('Should offer a key for each backup source, in the order they are shown', async () => {
  renderWithTheme(<BackupPanel api={fakeApi()} />)
  await screen.findByLabelText('Twelve Data key')
  const saves = screen.getAllByRole('button', { name: /^Save / })
  expect(saves.map((button) => button.getAttribute('aria-label'))).toEqual(['Save Twelve Data key', 'Save Alpha Vantage key', 'Save Finnhub key'])
  expect(saves.map((button) => button.textContent)).toEqual(['Save', 'Save', 'Save'])
  expect(screen.getAllByRole('group').map((row) => within(row).getByText(/^(Twelve Data|Alpha Vantage|Finnhub)$/).textContent)).toEqual([
    'Twelve Data',
    'Alpha Vantage',
    'Finnhub',
  ])
})

test('Should say in each row that no key is set, and that one is saved once it is', async () => {
  renderWithTheme(<BackupPanel api={fakeApi('alphaVantage')} />)
  const rows = await screen.findAllByRole('group')
  expect(rows.map((row) => within(row).getByText(/^(Not set|Key saved)$/).textContent)).toEqual(['Not set', 'Key saved', 'Not set'])
})

test('Should keep the long explanation of a source behind its info button until it is pressed', async () => {
  renderWithTheme(<BackupPanel api={fakeApi()} />)
  const user = userEvent.setup()
  const info = await screen.findByRole('button', { name: 'About Twelve Data' })
  expect(info.getAttribute('aria-expanded')).toBe('false')
  const help = screen.getByText(/^If Yahoo stops answering, .* from Twelve Data\./)
  expect(help.hasAttribute('hidden')).toBe(true)
  expect(info.getAttribute('aria-controls')).toBe(help.id)
  await user.click(info)
  expect(info.getAttribute('aria-expanded')).toBe('true')
  expect(help.hasAttribute('hidden')).toBe(false)
  await user.click(info)
  expect(help.hasAttribute('hidden')).toBe(true)
  expect(screen.getByText(/^If Yahoo fails and Twelve Data cannot answer, Alpha Vantage gives .* crypto \(about a year\)/)).toBeTruthy()
  expect(screen.getByText(/^When Yahoo fails, Finnhub gives the last price of US stocks for your lists\. It gives no chart history and fires no alerts\./)).toBeTruthy()
})

test('Should save the key of one source and say it is set without showing it', async () => {
  const api = fakeApi()
  renderWithTheme(<BackupPanel api={api} />)
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Finnhub key'), 'abcdef0123456789')
  await user.click(screen.getByRole('button', { name: 'Save Finnhub key' }))
  expect(api.saved).toEqual([['finnhub', 'abcdef0123456789']])
  expect(await screen.findByRole('button', { name: 'Remove Finnhub key' })).toBeTruthy()
  expect(screen.getByText('Finnhub gives the last price of US stocks when Yahoo fails three times in a row.')).toBeTruthy()
  expect(screen.queryByLabelText('Finnhub key')).toBeNull()
  expect(screen.queryByDisplayValue('abcdef0123456789')).toBeNull()
  expect(screen.getByLabelText('Twelve Data key')).toBeTruthy()
  expect(screen.getByLabelText('Alpha Vantage key')).toBeTruthy()
})

test('Should keep what is typed for one source while another is saved', async () => {
  renderWithTheme(<BackupPanel api={fakeApi()} />)
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Twelve Data key'), 'half')
  await user.type(screen.getByLabelText('Alpha Vantage key'), 'abcdef0123456789')
  await user.click(screen.getByRole('button', { name: 'Save Alpha Vantage key' }))
  expect(await screen.findByRole('button', { name: 'Remove Alpha Vantage key' })).toBeTruthy()
  expect(screen.getByLabelText<HTMLInputElement>('Twelve Data key').value).toBe('half')
})

test('Should say under its source alone that a key is not accepted', async () => {
  renderWithTheme(<BackupPanel api={fakeApi()} />)
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Alpha Vantage key'), 'bad')
  await user.click(screen.getByRole('button', { name: 'Save Alpha Vantage key' }))
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toBe('That does not look like an Alpha Vantage key.')
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  expect(alert.previousElementSibling?.contains(screen.getByLabelText('Alpha Vantage key'))).toBe(true)
})

test('Should say when a key could not be saved', async () => {
  const api = { ...fakeApi(), save: async () => Promise.reject(new Error('network')) }
  renderWithTheme(<BackupPanel api={api} />)
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Twelve Data key'), 'abcdef0123456789')
  await user.click(screen.getByRole('button', { name: 'Save Twelve Data key' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Could not save the key. Try again.')
})

test('Should remove a saved key and leave the others set', async () => {
  const api = fakeApi('twelveData', 'finnhub')
  renderWithTheme(<BackupPanel api={api} />)
  expect(await screen.findAllByText('Key saved')).toHaveLength(2)
  await userEvent.setup().click(screen.getByRole('button', { name: 'Remove Twelve Data key' }))
  expect(api.remove).toHaveBeenCalledWith('twelveData')
  expect(await screen.findByLabelText('Twelve Data key')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Remove Finnhub key' })).toBeTruthy()
})

test('Should keep Remove as a button of its own size, not stretched over the row', async () => {
  renderWithTheme(<BackupPanel api={fakeApi('finnhub')} />)
  const remove = await screen.findByRole('button', { name: 'Remove Finnhub key' })
  const row = screen.getByRole('group', { name: 'Finnhub' })
  expect(remove.parentElement).not.toBe(row)
  expect(row.contains(remove.parentElement)).toBe(true)
})

test('Should offer the three keys when the status cannot be read', async () => {
  const api = { ...fakeApi(), status: async () => Promise.reject(new Error('network')) }
  renderWithTheme(<BackupPanel api={api} />)
  expect(await screen.findByLabelText('Finnhub key')).toBeTruthy()
  expect(screen.getAllByRole('button', { name: /^Save / })).toHaveLength(3)
})

test('Should keep the keyboard on its source when a key is saved and when it is removed', async () => {
  renderWithTheme(<BackupPanel api={fakeApi()} />)
  const user = userEvent.setup()
  const input = await screen.findByLabelText('Finnhub key')
  input.focus()
  await user.keyboard('abcdef0123456789{Enter}')
  await waitFor(() => expect(input.isConnected).toBe(false))
  const remove = await screen.findByRole('button', { name: 'Remove Finnhub key' })
  expect(document.activeElement).toBe(remove)
  await user.keyboard('{Enter}')
  await waitFor(() => expect(remove.isConnected).toBe(false))
  expect(document.activeElement).toBe(await screen.findByLabelText('Finnhub key'))
})

test('Should keep the keyboard on the save button while a key is being saved, and if it fails', async () => {
  let fail: (error: Error) => void = () => undefined
  const save = vi.fn(() => new Promise<BackupStatus>((_resolve, reject) => (fail = reject)))
  renderWithTheme(<BackupPanel api={{ ...fakeApi(), save }} />)
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Finnhub key'), 'abcdef0123456789')
  const button = screen.getByRole('button', { name: 'Save Finnhub key' })
  button.focus()
  await user.keyboard('{Enter}')
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  expect(button.hasAttribute('disabled')).toBe(false)
  expect(button.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(button)
  await user.keyboard('{Enter}')
  expect(save).toHaveBeenCalledTimes(1)
  fail(new Error('network'))
  expect((await screen.findByRole('alert')).textContent).toBe('Could not save the key. Try again.')
  expect(button.getAttribute('aria-disabled')).toBe('false')
  expect(document.activeElement).toBe(button)
})

test('Should keep the keyboard on the remove button while a key is being removed, and if it fails', async () => {
  let fail: (error: Error) => void = () => undefined
  const remove = vi.fn(() => new Promise<BackupStatus>((_resolve, reject) => (fail = reject)))
  renderWithTheme(<BackupPanel api={{ ...fakeApi('finnhub'), remove }} />)
  const user = userEvent.setup()
  const button = await screen.findByRole('button', { name: 'Remove Finnhub key' })
  button.focus()
  await user.keyboard('{Enter}')
  await waitFor(() => expect(remove).toHaveBeenCalledTimes(1))
  expect(button.hasAttribute('disabled')).toBe(false)
  expect(button.getAttribute('aria-disabled')).toBe('true')
  expect(document.activeElement).toBe(button)
  await user.keyboard('{Enter}')
  expect(remove).toHaveBeenCalledTimes(1)
  fail(new Error('network'))
  expect((await screen.findByRole('alert')).textContent).toBe('Could not save the key. Try again.')
  expect(button.getAttribute('aria-disabled')).toBe('false')
  expect(document.activeElement).toBe(button)
})

test('Should leave the keyboard where it was moved to while a key was being saved', async () => {
  let finish: () => void = () => undefined
  const base = fakeApi()
  const save = vi.fn(
    (source: BackupSourceId, key: string) =>
      new Promise<BackupStatus>((resolve) => {
        finish = () => resolve(base.save(source, key))
      }),
  )
  renderWithTheme(<BackupPanel api={{ ...base, save }} />)
  const user = userEvent.setup()
  const saving = await screen.findByLabelText('Alpha Vantage key')
  saving.focus()
  await user.keyboard('abcdef0123456789{Enter}')
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  const elsewhere = screen.getByLabelText('Twelve Data key')
  elsewhere.focus()
  finish()
  await screen.findByRole('button', { name: 'Remove Alpha Vantage key' })
  expect(document.activeElement).toBe(elsewhere)
})

test('Should offer Save key as the primary button', async () => {
  renderWithTheme(<BackupPanel api={fakeApi()} />)
  const save = await screen.findByRole('button', { name: 'Save Finnhub key' })
  expect(declared(save, 'background')).toBe('rgb(41, 98, 255)')
  expect(declared(save, 'color')).toBe('rgb(255, 255, 255)')
})
