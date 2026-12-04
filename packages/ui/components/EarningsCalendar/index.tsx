import { type KeyboardEvent, type MouseEvent, useEffect, useMemo, useRef, useState } from 'react'
import { addDays } from '../../../shared/dates'
import type { Language } from '../../../shared/i18n/languages'
import type { Translate } from '../../../shared/i18n/translate'
import { displaySymbol } from '../../../shared/symbols'
import type { Earnings, EarningsTiming, SymbolList } from '../../../shared/types'
import { type CalendarEntry, calendarEntries, calendarItems, calendarWeek, shiftWeek, weekStart } from '../../domain/earningsCalendar'
import { focusedBefore, keepTabInside } from '../../domain/dialogFocus'
import { dateFormat } from '../../i18n/formats'
import { useLanguage, useT } from '../../i18n/LanguageContext'
import { SymbolLogo } from '../SymbolLogo'
import * as Styles from './styles'

type EarningsCalendarProps = {
  lists: SymbolList[]
  earnings: Record<string, Earnings>
  pending: number
  today: string
  badge: boolean
  onBadge: (on: boolean) => void
  onPick: (symbol: string) => void
  onClose: () => void
}

const ALL_LISTS = ''
const TIMING_MARKS: Record<EarningsTiming, string> = { pre: '☀', post: '☾' }

const asDate = (date: string): Date => new Date(`${date}T00:00:00Z`)

type Formats = { day: Intl.DateTimeFormat; year: Intl.DateTimeFormat; weekday: Intl.DateTimeFormat }

const formatsOf = (language: Language): Formats => ({
  day: dateFormat(language, { month: 'short', day: 'numeric', timeZone: 'UTC' }),
  year: dateFormat(language, { year: 'numeric', timeZone: 'UTC' }),
  weekday: dateFormat(language, { weekday: 'short', timeZone: 'UTC' }),
})

const weekLabel = (monday: string, { day, year }: Formats, t: Translate): string => {
  const friday = asDate(addDays(monday, 4))
  return t('calendar.weekRange', { from: day.format(asDate(monday)), to: day.format(friday), year: year.format(friday) })
}

const dayLabel = (date: string, weekend: boolean, { day, weekday }: Formats, t: Translate): string =>
  weekend ? t('calendar.weekend', { date: day.format(asDate(date)) }) : `${weekday.format(asDate(date))} ${day.format(asDate(date))}`

const weekdayOf = (date: string, { weekday }: Formats): string => weekday.format(asDate(date))

const entryLabel = (entry: CalendarEntry, weekend: boolean, formats: Formats, t: Translate): string =>
  [
    displaySymbol(entry.symbol),
    entry.name,
    ...(weekend ? [`${weekdayOf(entry.date, formats)} ${formats.day.format(asDate(entry.date))}`] : []),
    ...(entry.timing ? [t(entry.timing === 'pre' ? 'calendar.beforeOpen' : 'calendar.afterClose')] : []),
    ...(entry.estimate ? [t('calendar.estimated')] : []),
  ].join(', ')

export const EarningsCalendar = ({ lists, earnings, pending, today, badge, onBadge, onPick, onClose }: EarningsCalendarProps) => {
  const t = useT()
  const formats = formatsOf(useLanguage())
  const [monday, setMonday] = useState(() => weekStart(today))
  const [listId, setListId] = useState(ALL_LISTS)
  const dialogRef = useRef<HTMLDivElement>(null)
  const entries = useMemo(() => calendarEntries(calendarItems(lists), earnings), [lists, earnings])
  const days = calendarWeek(entries, monday, listId === ALL_LISTS ? null : listId)
  const namesOf = (entry: CalendarEntry): string =>
    entry.lists.map((id) => lists.find((list) => list.id === id)?.name ?? '').filter(Boolean).join(', ')

  useEffect(() => {
    const previous = focusedBefore()
    dialogRef.current?.focus()
    return () => previous?.focus()
  }, [])

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onClose()
    keepTabInside(event, dialogRef.current)
  }

  const handleBackdrop = (event: MouseEvent) => {
    if (event.target === event.currentTarget) onClose()
  }

  const pick = (symbol: string) => {
    onPick(symbol)
    onClose()
  }

  return (
    <Styles.Backdrop onClick={handleBackdrop}>
      <Styles.Dialog ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('calendar.label')} onKeyDown={handleKeyDown}>
        <Styles.Header>
          <Styles.Title>{t('calendar.title')}</Styles.Title>
          <Styles.Nav>
            <Styles.NavButton type="button" aria-label={t('calendar.previous')} title={t('calendar.previous')} onClick={() => setMonday(shiftWeek(monday, -1))}>
              ‹
            </Styles.NavButton>
            <Styles.Range>{weekLabel(monday, formats, t)}</Styles.Range>
            <Styles.NavButton type="button" aria-label={t('calendar.next')} title={t('calendar.next')} onClick={() => setMonday(shiftWeek(monday, 1))}>
              ›
            </Styles.NavButton>
            <Styles.TextButton type="button" onClick={() => setMonday(weekStart(today))}>
              {t('calendar.thisWeek')}
            </Styles.TextButton>
          </Styles.Nav>
          <Styles.Filter aria-label={t('calendar.show')} value={listId} onChange={(event) => setListId(event.target.value)}>
            <option value={ALL_LISTS}>{t('calendar.allLists')}</option>
            {lists.map((list) => (
              <option key={list.id} value={list.id}>
                {[list.icon, list.name].filter(Boolean).join(' ')}
              </option>
            ))}
          </Styles.Filter>
          <Styles.NavButton type="button" aria-label={t('calendar.close')} title={t('calendar.close')} onClick={onClose}>
            ×
          </Styles.NavButton>
        </Styles.Header>
        {pending > 0 && <Styles.Status role="status">{t.plural('calendar.loading', pending)}</Styles.Status>}
        <Styles.Week $days={days.length}>
          {days.map((day, index) => (
            <Styles.Day key={day.date} role="group" aria-label={dayLabel(day.date, index >= 5, formats, t)} $today={day.date === today}>
              <Styles.DayName>{dayLabel(day.date, index >= 5, formats, t)}</Styles.DayName>
              {day.entries.map((entry) => (
                <Styles.Entry
                  key={`${entry.symbol}-${entry.date}`}
                  type="button"
                  aria-label={entryLabel(entry, index >= 5, formats, t)}
                  title={[entry.name, namesOf(entry)].filter(Boolean).join(' · ')}
                  $past={entry.kind === 'past'}
                  onClick={() => pick(entry.symbol)}
                >
                  <SymbolLogo symbol={entry.symbol} size={16} />
                  <Styles.Ticker>{displaySymbol(entry.symbol)}</Styles.Ticker>
                  {index >= 5 && <Styles.Weekday>{weekdayOf(entry.date, formats)}</Styles.Weekday>}
                  {entry.timing && <Styles.Mark aria-hidden="true">{TIMING_MARKS[entry.timing]}</Styles.Mark>}
                  {entry.estimate && <Styles.Mark aria-hidden="true">~</Styles.Mark>}
                </Styles.Entry>
              ))}
            </Styles.Day>
          ))}
        </Styles.Week>
        <Styles.Footer>
          <Styles.Legend>{t('calendar.legend')}</Styles.Legend>
          <Styles.Check>
            <input type="checkbox" checked={badge} onChange={(event) => onBadge(event.target.checked)} />
            {t('calendar.badge')}
          </Styles.Check>
        </Styles.Footer>
      </Styles.Dialog>
    </Styles.Backdrop>
  )
}
