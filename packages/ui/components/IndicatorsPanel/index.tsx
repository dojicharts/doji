import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { MAX_SMAS } from '../../../shared/limits'
import { DEFAULT_STATE, type Indicators } from '../../../shared/types'
import {
  AVERAGE_ALIASES,
  INDICATOR_ALIASES,
  INDICATOR_GROUPS,
  INDICATOR_LABELS,
  type IndicatorId,
  activeCount,
  averageName,
  hasSettings,
  isOn,
  matches,
  withOn,
} from '../../domain/indicatorList'
import { newId } from '../../domain/newId'
import { addSma } from '../../domain/smaConfig'
import { useT } from '../../i18n/LanguageContext'
import { ActionButton, SecondaryButton } from '../../styles'
import { IndicatorSettings, type SettingsTarget, settingsName } from '../IndicatorSettings'
import { BackIcon, CloseIcon, GearIcon } from '../IndicatorSettings/icons'
import * as Styles from './styles'

type IndicatorsPanelProps = {
  indicators: Indicators
  onIndicators: (indicators: Indicators) => void
}

const keyOf = (target: SettingsTarget): string => (typeof target === 'string' ? target : `average:${target.average}`)

export const IndicatorsPanel = ({ indicators, onIndicators }: IndicatorsPanelProps) => {
  const t = useT()
  const rootRef = useRef<HTMLDivElement>(null)
  const settingsRef = useRef<HTMLDivElement>(null)
  const resetRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const idBase = useId()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<SettingsTarget | null>(null)
  const [asking, setAsking] = useState(false)
  // The gear to go back to once the settings close, or the button of the reset.
  const returnTo = useRef<string | null>(null)
  const refocusReset = useRef(false)

  const closeSettings = () => {
    if (open !== null) returnTo.current = keyOf(open)
    setOpen(null)
  }

  useLayoutEffect(() => {
    if (open !== null || returnTo.current === null) return
    const key = returnTo.current
    returnTo.current = null
    rootRef.current?.querySelector<HTMLElement>(`[data-gear="${key}"]`)?.focus()
  }, [open])

  useEffect(() => {
    if (open === null) return
    const body = settingsRef.current
    body?.querySelector<HTMLElement>('input:not([disabled]), button:not([disabled])')?.focus()
  }, [open])

  useLayoutEffect(() => {
    if (!refocusReset.current) return
    refocusReset.current = false
    resetRef.current?.focus()
  }, [asking])

  useEffect(() => {
    if (asking) cancelRef.current?.focus()
  }, [asking])

  const measureMore = () => {
    const list = listRef.current
    setMore(list !== null && list.scrollHeight - list.scrollTop - list.clientHeight > 1)
  }

  useLayoutEffect(measureMore)

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || open === null) return
    event.stopPropagation()
    closeSettings()
  }

  const stopAsking = (reset: boolean) => {
    if (reset) onIndicators(DEFAULT_STATE.indicators)
    refocusReset.current = true
    setAsking(false)
  }

  const showAverages = matches(query, AVERAGE_ALIASES) || indicators.sma.some((item) => matches(query, [averageName(item)]))
  const groups = INDICATOR_GROUPS.map(({ group, label, items }) => ({
    group,
    label,
    average: group === 'price' && showAverages,
    ids: items.filter((id) => matches(query, [t(INDICATOR_LABELS[id]), ...INDICATOR_ALIASES[id]])),
  })).filter((entry) => entry.average || entry.ids.length > 0)

  const gear = (target: SettingsTarget) => (
    <Styles.IconButton
      type="button"
      data-gear={keyOf(target)}
      title={t('indicators.settings')}
      aria-label={t('indicators.settingsOf', { name: settingsName(target, indicators, t) })}
      onClick={() => setOpen(target)}
    >
      <GearIcon />
    </Styles.IconButton>
  )

  const row = (id: IndicatorId) => (
    <Styles.Row key={id}>
      <Styles.Toggle>
        <Styles.Switch
          type="checkbox"
          role="switch"
          checked={isOn(indicators, id)}
          onChange={(event) => onIndicators(withOn(indicators, id, event.target.checked))}
        />
        <Styles.Name>{t(INDICATOR_LABELS[id])}</Styles.Name>
      </Styles.Toggle>
      {hasSettings(id) && gear(id)}
    </Styles.Row>
  )

  const averages = indicators.sma.map((item) => {
    const name = averageName(item)
    return (
      <Styles.Row key={item.id}>
        <Styles.Dot $color={item.color} aria-hidden="true" />
        <Styles.AverageName>{name}</Styles.AverageName>
        {gear({ average: item.id })}
        <Styles.IconButton
          type="button"
          title={t('indicators.remove', { name })}
          aria-label={t('indicators.remove', { name })}
          onClick={() =>
            onIndicators({ ...indicators, sma: indicators.sma.filter((other) => other.id !== item.id) })
          }
        >
          <CloseIcon />
        </Styles.IconButton>
      </Styles.Row>
    )
  })

  const addAverage = () => {
    const next = addSma(indicators.sma, newId)
    if (next !== indicators.sma) onIndicators({ ...indicators, sma: next })
  }

  if (open !== null) {
    return (
      <Styles.Root ref={rootRef} onKeyDown={handleKeyDown}>
        <Styles.SettingsHeader>
          <Styles.IconButton type="button" aria-label={t('indicators.back')} title={t('indicators.back')} onClick={closeSettings}>
            <BackIcon />
          </Styles.IconButton>
          {settingsName(open, indicators, t)}
        </Styles.SettingsHeader>
        <Styles.SettingsBody ref={settingsRef}>
          <IndicatorSettings target={open} indicators={indicators} onIndicators={onIndicators} />
        </Styles.SettingsBody>
      </Styles.Root>
    )
  }

  return (
    <Styles.Root ref={rootRef} onKeyDown={handleKeyDown}>
      <Styles.Header>
        <Styles.TitleLine>
          <Styles.Title>{t('topBar.indicators')}</Styles.Title>
          <Styles.Count>{t.plural('indicators.active', activeCount(indicators))}</Styles.Count>
        </Styles.TitleLine>
        <Styles.Search
          type="search"
          aria-label={t('indicators.search.label')}
          placeholder={t('indicators.search.placeholder')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </Styles.Header>
      <Styles.ListArea>
        <Styles.List ref={listRef} onScroll={measureMore}>
          {groups.length === 0 && <Styles.Empty>{t('indicators.noMatch', { query: query.trim() })}</Styles.Empty>}
          {groups.map(({ group, label, average, ids }) => (
            <Styles.Group key={group} role="group" aria-labelledby={`${idBase}-${group}`}>
              <Styles.SectionTitle id={`${idBase}-${group}`} $first={group === groups[0].group}>
                {t(label)}
              </Styles.SectionTitle>
              {average && averages}
              {average && (
                <Styles.AddRow>
                  <SecondaryButton type="button" $compact disabled={indicators.sma.length >= MAX_SMAS} onClick={addAverage}>
                    {t('topBar.sma.add')}
                  </SecondaryButton>
                </Styles.AddRow>
              )}
              {ids.map(row)}
            </Styles.Group>
          ))}
        </Styles.List>
        <Styles.MoreBelow $on={more} data-fade="" aria-hidden="true" />
      </Styles.ListArea>
      <Styles.Footer>
        {asking ? (
          <>
            <Styles.Question role="alert">{t('indicators.reset.ask')}</Styles.Question>
            <Styles.FooterActions>
              <SecondaryButton ref={cancelRef} type="button" $compact onClick={() => stopAsking(false)}>
                {t('indicators.reset.cancel')}
              </SecondaryButton>
              <ActionButton type="button" $compact onClick={() => stopAsking(true)}>
                {t('indicators.reset.confirm')}
              </ActionButton>
            </Styles.FooterActions>
          </>
        ) : (
          <SecondaryButton ref={resetRef} type="button" $compact onClick={() => setAsking(true)}>
            {t('indicators.reset')}
          </SecondaryButton>
        )}
      </Styles.Footer>
    </Styles.Root>
  )
}
