import { useTheme } from 'styled-components'
import { displaySymbol } from '../../../shared/symbols'
import type { Translate } from '../../../shared/i18n/translate'
import type { SymbolMetrics } from '../../../shared/symbolMetrics'
import type { Earnings, ExtendedQuote, ExtendedSession, FlagColor, Holding, Quote, SymbolInfo, WatchColumn } from '../../../shared/types'
import { formatPercent, formatPrice } from '../../chart/format'
import { columnCell } from '../../domain/watchColumns'
import { useT } from '../../i18n/LanguageContext'
import { SymbolLogo } from '../SymbolLogo'
import { FlagPicker } from './FlagPicker'
import { LastPrice } from './LastPrice'
import * as Styles from './styles'

type SymbolRowProps = {
  item: SymbolInfo
  quote: Quote | undefined
  active: boolean
  priceOnly?: number
  earningsIn?: number
  columns?: WatchColumn[]
  metrics?: SymbolMetrics
  earnings?: Earnings
  flag?: FlagColor | null
  holding?: Holding
  onFlag?: (symbol: string, color: FlagColor | null) => void
  onSelect: (symbol: string) => void
  onRemove?: (symbol: string) => void
}

const MISSING = '—'
const NO_COLUMNS: WatchColumn[] = []
const sessionLabel = (session: ExtendedSession, t: Translate): string => t(`watchlist.session.${session}`)

const describeExtended = (extended: ExtendedQuote, symbol: string, t: Translate): string =>
  t('watchlist.extended', {
    session: sessionLabel(extended.session, t),
    price: formatPrice(extended.price, symbol),
    percent: formatPercent(extended.changePercent),
  })

const earningsLabel = (days: number, t: Translate): string =>
  days === 0 ? t('watchlist.earningsToday') : t.plural('watchlist.earningsIn', days)

export const SymbolRow = ({
  item,
  quote,
  active,
  priceOnly,
  earningsIn,
  columns = NO_COLUMNS,
  metrics,
  earnings,
  flag = null,
  holding,
  onFlag,
  onSelect,
  onRemove,
}: SymbolRowProps) => {
  const theme = useTheme()
  const t = useT()
  const extended = quote?.extended ?? null
  const extra = columns.length
  const price = priceOnly ?? quote?.price
  const regular = priceOnly === undefined ? quote : undefined
  const changeColor = regular ? (regular.change < 0 ? theme.ui.down : theme.ui.up) : undefined

  return (
    <>
      <Styles.RowButton type="button" title={item.name} aria-current={active ? 'true' : undefined} $extra={extra} onClick={() => onSelect(item.symbol)}>
        <Styles.Symbol>
          <SymbolLogo symbol={item.symbol} />
          <Styles.Ticker>{displaySymbol(item.symbol)}</Styles.Ticker>
          {earningsIn !== undefined && (
            <Styles.EarningsSoon role="img" aria-label={earningsLabel(earningsIn, t)} title={earningsLabel(earningsIn, t)}>
              {earningsIn === 0 ? t('watchlist.earningsBadge.today') : t('watchlist.earningsBadge.days', { days: earningsIn })}
            </Styles.EarningsSoon>
          )}
          {extended && (
            <Styles.SessionDot
              $session={extended.session}
              role="img"
              aria-label={sessionLabel(extended.session, t)}
              title={sessionLabel(extended.session, t)}
            />
          )}
        </Styles.Symbol>
        <Styles.Number $wideOnly $extra={extra}>
          {price !== undefined ? <LastPrice price={price} symbol={item.symbol} /> : MISSING}
        </Styles.Number>
        <Styles.Number $color={changeColor}>{regular ? formatPercent(regular.changePercent) : MISSING}</Styles.Number>
        {extended ? (
          <Styles.Number
            $widestOnly
            $extra={extra}
            $color={extended.changePercent < 0 ? theme.ui.down : theme.ui.up}
            title={describeExtended(extended, item.symbol, t)}
          >
            {formatPercent(extended.changePercent)}
          </Styles.Number>
        ) : (
          <Styles.Number $widestOnly $extra={extra}>
            {MISSING}
          </Styles.Number>
        )}
        {columns.map((column) => {
          const cell = columnCell(column, { symbol: item.symbol, metrics, earnings, holding, quote }, t)
          return (
            <Styles.Number key={column} title={cell.title}>
              {cell.text}
            </Styles.Number>
          )
        })}
      </Styles.RowButton>
      {onFlag && <FlagPicker symbol={item.symbol} flag={flag} onFlag={(color) => onFlag(item.symbol, color)} />}
      {onRemove && (
        <Styles.RemoveButton type="button" aria-label={t('watchlist.removeSymbol', { symbol: displaySymbol(item.symbol) })} onClick={() => onRemove(item.symbol)}>
          ×
        </Styles.RemoveButton>
      )}
    </>
  )
}
