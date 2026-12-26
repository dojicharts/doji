import { afterEach, expect, test, vi } from 'vitest'
import { pressButton } from './testClick'

const add = (html: string): void => {
  document.body.insertAdjacentHTML('beforeend', html)
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.useRealTimers()
})

test('Should press a button by its label, and by its text', async () => {
  const pressed: string[] = []
  add('<button aria-label="Save image">icon</button><button> Export settings </button>')
  document.querySelectorAll('button').forEach((button) => button.addEventListener('click', () => pressed.push(button.textContent ?? '')))
  expect(await pressButton('Save image')).toBe(true)
  expect(await pressButton('Export settings')).toBe(true)
  expect(pressed).toEqual(['icon', ' Export settings '])
})

test('Should press a link by its text', async () => {
  const pressed = vi.fn((event: Event) => event.preventDefault())
  add('<a href="https://example.com/notes">What\'s new</a>')
  document.querySelector('a')?.addEventListener('click', pressed)
  expect(await pressButton("What's new")).toBe(true)
  expect(pressed).toHaveBeenCalledTimes(1)
})

test('Should wait for a button that appears later', async () => {
  vi.useFakeTimers()
  const pressed = vi.fn()
  const result = pressButton('Export as CSV')
  await vi.advanceTimersByTimeAsync(500)
  add('<button>Export as CSV</button>')
  document.querySelector('button')?.addEventListener('click', pressed)
  await vi.advanceTimersByTimeAsync(200)
  expect(await result).toBe(true)
  expect(pressed).toHaveBeenCalledTimes(1)
})

test('Should give up after the limit, returning false and pressing nothing', async () => {
  vi.useFakeTimers()
  const pressed = vi.fn()
  add('<button>Other</button>')
  document.querySelector('button')?.addEventListener('click', pressed)
  const result = pressButton('Save image', 1000)
  await vi.advanceTimersByTimeAsync(1500)
  expect(await result).toBe(false)
  expect(pressed).not.toHaveBeenCalled()
})
