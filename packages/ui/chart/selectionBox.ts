import type { Box } from './toolbarSpot'

// Where the selected drawing is on the chart, for the bar of the line to stand next to it.
export type SelectionStore = {
  get: () => Box | null
  set: (box: Box | null) => void
  subscribe: (listener: () => void) => () => void
}

const same = (a: Box | null, b: Box | null): boolean =>
  a === b || (a !== null && b !== null && a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom)

export const createSelectionStore = (): SelectionStore => {
  const listeners = new Set<() => void>()
  let current: Box | null = null

  const set = (box: Box | null): void => {
    if (same(box, current)) return
    current = box
    listeners.forEach((listener) => listener())
  }

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  return { get: () => current, set, subscribe }
}
