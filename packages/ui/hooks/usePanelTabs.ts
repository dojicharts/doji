import { useCallback, useRef, useState } from 'react'
import { NO_PANELS, type PanelTab, type Panels, readPanels, togglePanel } from '../domain/panelTabs'

// Kept in this browser and not in state.json: which panel is open is a preference of this screen, and a new saved field
// needs a new STATE_FORMAT, which other computers would tell as another version of doji. Each window reads it at load and
// does not follow the others.
const KEY = 'doji.panels'

type Kept = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const load = (storage?: Kept): Panels => {
  try {
    return readPanels((storage ?? window.localStorage).getItem(KEY))
  } catch {
    return NO_PANELS
  }
}

const keep = (panels: Panels, storage?: Kept) => {
  try {
    const kept = storage ?? window.localStorage
    if (panels.open === null && Object.keys(panels.heights).length === 0) kept.removeItem(KEY)
    else kept.setItem(KEY, JSON.stringify(panels))
  } catch {
    // It then lasts as long as this tab.
  }
}

// The tab open under the watchlist, if any, and the height of the panel of each one.
export const usePanelTabs = (storage?: Kept) => {
  const [panels, setPanels] = useState(() => load(storage))
  const latest = useRef(panels)

  const change = useCallback(
    (next: (current: Panels) => Panels) => {
      latest.current = next(latest.current)
      setPanels(latest.current)
      keep(latest.current, storage)
    },
    [storage],
  )

  const toggle = useCallback((tab: PanelTab) => change((current) => togglePanel(current, tab)), [change])

  const setHeight = useCallback(
    (tab: PanelTab, height: number) => change((current) => ({ ...current, heights: { ...current.heights, [tab]: height } })),
    [change],
  )

  const heightOf = useCallback((tab: PanelTab): number | undefined => panels.heights[tab], [panels])

  return { open: panels.open, heightOf, toggle, setHeight }
}
