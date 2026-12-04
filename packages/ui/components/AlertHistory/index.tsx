import { useTheme } from 'styled-components'
import type { Language } from '../../../shared/i18n/languages'
import { displaySymbol } from '../../../shared/symbols'
import type { AlertEvent } from '../../../shared/types'
import { formatPrice } from '../../chart/format'
import { dateFormat } from '../../i18n/formats'
import { useLanguage, useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type AlertHistoryProps = { events: AlertEvent[]; onPick: (symbol: string) => void; onClear: () => void }

const twoDigits = (value: number): string => String(value).padStart(2, '0')

const whenOf = (at: string, language: Language): string => {
  const date = new Date(at)
  const month = dateFormat(language, { month: 'short' }).format(date)
  return `${date.getDate()} ${month} ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`
}

const whatOf = (event: AlertEvent): string => event.label ?? `Crossed ${formatPrice(event.level, event.symbol)}`

const Entry = ({ event, onPick }: { event: AlertEvent; onPick: (symbol: string) => void }) => {
  const theme = useTheme()
  const language = useLanguage()
  const up = event.direction === 'up'
  return (
    <li>
      <Styles.Entry
        type="button"
        aria-label={`${displaySymbol(event.symbol)} ${whatOf(event)} going ${event.direction}, at ${formatPrice(event.price, event.symbol)}, ${whenOf(event.at, language)}`}
        title={event.text ?? undefined}
        onClick={() => onPick(event.symbol)}
      >
        <Styles.When>{whenOf(event.at, language)}</Styles.When>
        <Styles.Code>{displaySymbol(event.symbol)}</Styles.Code>
        <Styles.What>
          {`${whatOf(event)} `}
          <Styles.Arrow $color={up ? theme.ui.up : theme.ui.down}>{up ? '▲' : '▼'}</Styles.Arrow>
        </Styles.What>
        <Styles.Price>{formatPrice(event.price, event.symbol)}</Styles.Price>
      </Styles.Entry>
    </li>
  )
}

export const AlertHistory = ({ events, onPick, onClear }: AlertHistoryProps) => {
  const t = useT()
  return (
    <Styles.Panel>
      <Styles.Header>
        <Styles.Title>{t('alertHistory.title')}</Styles.Title>
        {events.length > 0 && (
          <Styles.Clear type="button" aria-label={t('alertHistory.clearAll')} onClick={onClear}>
            {t('alertHistory.clear')}
          </Styles.Clear>
        )}
      </Styles.Header>
      {events.length === 0 ? (
        <Styles.Note>{t('alertHistory.empty')}</Styles.Note>
      ) : (
        <Styles.List aria-label={t('alertHistory.list')}>
          {events.map((event) => (
            <Entry key={event.id} event={event} onPick={onPick} />
          ))}
        </Styles.List>
      )}
    </Styles.Panel>
  )
}
