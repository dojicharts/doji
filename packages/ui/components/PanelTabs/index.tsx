import { type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react'
import { displaySymbol } from '../../../shared/symbols'
import { PANEL_TABS, type PanelTab, TICKER_MIN_WIDTH } from '../../domain/panelTabs'
import { useLanguage, useT } from '../../i18n/LanguageContext'
import { TAB_ICONS } from './icons'
import { PanelResizer } from './PanelResizer'
import * as Styles from './styles'

type PanelTabsProps = {
  symbol: string
  open: PanelTab | null
  onToggle: (tab: PanelTab) => void
  height: number | undefined
  onHeight: (height: number) => void
  marks: { position: boolean; notes: boolean }
  children: ReactNode
}

export const PanelTabs = ({ symbol, open, onToggle, height, onHeight, marks, children }: PanelTabsProps) => {
  const t = useT()
  const id = useId()
  const language = useLanguage()
  const body = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const tablist = useRef<HTMLDivElement>(null)
  const [lastFocused, setLastFocused] = useState<PanelTab>(open ?? 'position')
  const shown = displaySymbol(symbol)
  const tabId = (tab: PanelTab) => `${id}-tab-${tab}`
  const panelId = `${id}-panel`

  // The names show while they fit beside a fixed room for the ticker, whatever the symbol is and whether it has a note or a
  // position: it is measured with them, and only then hidden. A longer ticker gives way with an ellipsis.
  useLayoutEffect(() => {
    const element = bar.current
    if (!element || !tablist.current) return undefined
    const fit = () => {
      element.removeAttribute('data-compact')
      const needed = (tablist.current?.offsetWidth ?? 0) + TICKER_MIN_WIDTH
      element.toggleAttribute('data-compact', needed > element.clientWidth)
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    return () => observer.disconnect()
  }, [language])

  const handleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = PANEL_TABS.findIndex((tab) => tabId(tab) === (event.target as HTMLElement).id)
    if (index < 0) return
    const last = PANEL_TABS.length - 1
    const target =
      event.key === 'ArrowRight' ? (index + 1) % PANEL_TABS.length
      : event.key === 'ArrowLeft' ? (index + last) % PANEL_TABS.length
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : null
    if (target === null) return
    event.preventDefault()
    document.getElementById(tabId(PANEL_TABS[target]))?.focus()
  }

  return (
    <Styles.Root>
      {open && <PanelResizer height={height} measure={() => body.current?.offsetHeight ?? 0} onResize={onHeight} />}
      <Styles.Bar ref={bar}>
        <Styles.Tabs ref={tablist} role="tablist" aria-label={t('panels.label')} onKeyDown={handleKey}>
          {PANEL_TABS.map((tab) => {
            const Icon = TAB_ICONS[tab]
            const mark = tab === 'position' ? marks.position : tab === 'notes' ? marks.notes : false
            return (
              <Styles.Tab
                key={tab}
                id={tabId(tab)}
                type="button"
                role="tab"
                tabIndex={tab === lastFocused ? 0 : -1}
                aria-selected={open === tab}
                aria-expanded={open === tab}
                aria-controls={open === tab ? panelId : undefined}
                aria-label={t(`${tab}.toggle`, { symbol: shown })}
                title={t(`${tab}.title`)}
                onFocus={() => setLastFocused(tab)}
                onClick={() => {
                  setLastFocused(tab)
                  onToggle(tab)
                }}
              >
                <Icon />
                <Styles.Label>{t(`${tab}.title`)}</Styles.Label>
                {mark && <Styles.Mark role="img" aria-label={t(tab === 'position' ? 'position.has' : 'notes.has')} />}
              </Styles.Tab>
            )
          })}
        </Styles.Tabs>
        <Styles.Symbol title={shown}>{shown}</Styles.Symbol>
      </Styles.Bar>
      {open && (
        <Styles.Body ref={body} id={panelId} role="tabpanel" aria-labelledby={tabId(open)} $height={height}>
          {children}
        </Styles.Body>
      )}
    </Styles.Root>
  )
}
