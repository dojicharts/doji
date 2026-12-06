import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { SavedFilter } from '../../../shared/types'
import { describeConditions } from '../../domain/filters'
import { useT } from '../../i18n/LanguageContext'
import { moveInMenu, stopsOf } from '../TopBar/menuKeys'
import * as Styles from './styles'

type FilterBarProps = {
  filters: SavedFilter[]
  active: SavedFilter | null
  shown: number
  total: number
  onApply: (id: string | null) => void
  onNew: () => void
  onEdit: () => void
  onSaveAsList: () => void
}

const FunnelIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 3h11L9.5 8.2V12.5l-3 1.5V8.2z" />
  </svg>
)

export const FilterBar = ({ filters, active, shown, total, onApply, onNew, onEdit, onSaveAsList }: FilterBarProps) => {
  const t = useT()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const focusAt = useRef<'first' | 'last'>('first')

  const summary = active ? `${active.name} · ${t('filter.count', { shown, total })}` : t('filter.label')

  const focusIn = (where: 'first' | 'last') => {
    const stops = menuRef.current ? stopsOf(menuRef.current) : []
    ;(where === 'first' ? stops[0] : stops.at(-1))?.focus()
  }

  useEffect(() => {
    if (!open) return undefined
    const where = focusAt.current
    focusAt.current = 'first'
    focusIn(where)
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (rootRef.current?.contains(document.activeElement)) triggerRef.current?.focus()
      setOpen(false)
    }
    const handleDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('keydown', handleKey)
    window.addEventListener('pointerdown', handleDown)
    return () => {
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('pointerdown', handleDown)
    }
  }, [open])

  const choose = (action: () => void) => {
    setOpen(false)
    triggerRef.current?.focus()
    action()
  }

  const handleTriggerKey = (event: ReactKeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const where = event.key === 'ArrowUp' ? 'last' : 'first'
    if (open) return focusIn(where)
    focusAt.current = where
    setOpen(true)
  }

  return (
    <Styles.Root ref={rootRef}>
      <Styles.Trigger
        ref={triggerRef}
        type="button"
        aria-label={t('filter.label')}
        aria-haspopup="menu"
        aria-expanded={open}
        title={summary}
        $active={active !== null}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={handleTriggerKey}
      >
        <FunnelIcon />
        {active && <Styles.ActiveDot aria-hidden="true" />}
      </Styles.Trigger>
      {open && (
        <Styles.Menu
          ref={menuRef}
          role="menu"
          aria-label={t('filter.saved')}
          onKeyDown={(event) => moveInMenu(event, event.currentTarget)}
        >
          {filters.map((filter) => (
            <Styles.Item
              key={filter.id}
              type="button"
              role="menuitemradio"
              aria-checked={filter.id === active?.id}
              aria-label={filter.scope === 'all' ? `${filter.name} · ${t('filter.allLists')}` : filter.name}
              title={describeConditions(filter.conditions, t)}
              $active={filter.id === active?.id}
              onClick={() => choose(() => onApply(filter.id))}
            >
              {filter.name}
              {filter.scope === 'all' && <Styles.Scope>{` · ${t('filter.allLists')}`}</Styles.Scope>}
            </Styles.Item>
          ))}
          {filters.length > 0 && <Styles.Divider />}
          <Styles.Item type="button" role="menuitem" onClick={() => choose(onNew)}>
            {t('filter.new')}
          </Styles.Item>
          {active && (
            <>
              <Styles.Divider />
              <Styles.Caption aria-hidden="true">{summary}</Styles.Caption>
              <Styles.Item type="button" role="menuitem" onClick={() => choose(onEdit)}>
                {t('filter.edit')}
              </Styles.Item>
              <Styles.Item type="button" role="menuitem" disabled={shown === 0} onClick={() => choose(onSaveAsList)}>
                {t('filter.saveAsList')}
              </Styles.Item>
              <Styles.Item type="button" role="menuitem" onClick={() => choose(() => onApply(null))}>
                {t('filter.clear')}
              </Styles.Item>
            </>
          )}
        </Styles.Menu>
      )}
    </Styles.Root>
  )
}
