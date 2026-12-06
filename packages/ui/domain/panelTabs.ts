export const PANEL_TABS = ['position', 'company', 'news', 'notes'] as const

export type PanelTab = (typeof PANEL_TABS)[number]

export const PANEL_MIN_HEIGHT = 80

export const PANEL_KEY_STEP = 16

// The room the bar keeps for the ticker, with its padding, before the names of the tabs give way to the icons.
export const TICKER_MIN_WIDTH = 64

const STORED_MAX_HEIGHT = 2000

export type Panels = { open: PanelTab | null; heights: Partial<Record<PanelTab, number>> }

export const NO_PANELS: Panels = { open: null, heights: {} }

const isTab = (value: unknown): value is PanelTab => PANEL_TABS.some((tab) => tab === value)

export const clampPanelHeight = (height: number, max: number): number =>
  Math.min(Math.max(Math.round(height), PANEL_MIN_HEIGHT), Math.max(Math.round(max), PANEL_MIN_HEIGHT))

// What a browser kept, however damaged: it never throws and drops what it cannot use.
export const readPanels = (text: string | null): Panels => {
  if (text === null) return NO_PANELS
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return NO_PANELS
  }
  if (typeof parsed !== 'object' || parsed === null) return NO_PANELS
  const { open, heights } = parsed as { open?: unknown; heights?: unknown }
  const kept: Panels['heights'] = {}
  if (typeof heights === 'object' && heights !== null) {
    for (const [tab, height] of Object.entries(heights)) {
      if (isTab(tab) && typeof height === 'number' && Number.isFinite(height)) kept[tab] = clampPanelHeight(height, STORED_MAX_HEIGHT)
    }
  }
  return { open: isTab(open) ? open : null, heights: kept }
}

export const togglePanel = (panels: Panels, tab: PanelTab): Panels => ({ ...panels, open: panels.open === tab ? null : tab })
