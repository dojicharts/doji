import { isTrend } from '../../../shared/drawings'
import type { Translate } from '../../../shared/i18n/translate'
import { displaySymbol } from '../../../shared/symbols'
import type { Drawing } from '../../../shared/types'
import { formatPrice } from '../../chart/format'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type DrawingsListProps = { symbol: string; drawings: Drawing[]; onChange: (drawings: Drawing[]) => void }

const nameOf = (drawing: Drawing, t: Translate): string => {
  if (isTrend(drawing)) return t(drawing.arrow ? 'drawingsList.arrow' : 'drawingsList.trend')
  if (drawing.kind === 'hline') return t(drawing.from ? 'drawingsList.ray' : 'drawingsList.hline')
  if (drawing.kind === 'vline') return t('drawingsList.vline')
  if (drawing.kind === 'channel') return t('drawingsList.channel')
  if (drawing.kind === 'rect') return t('drawingsList.rect')
  if (drawing.kind === 'zone') return t('drawingsList.zone')
  if (drawing.kind === 'note') return t('drawingsList.note')
  return t(drawing.side === 'long' ? 'drawingsList.long' : 'drawingsList.short')
}

const levelOf = (drawing: Drawing, symbol: string, t: Translate): string => {
  const price = (value: number) => formatPrice(value, symbol)
  if (drawing.kind === 'hline') return drawing.from ? t('drawingsList.from', { price: price(drawing.value), date: drawing.from }) : price(drawing.value)
  if (drawing.kind === 'vline') return drawing.date
  if (drawing.kind === 'zone') return `${price(drawing.bottom)} – ${price(drawing.top)}`
  if (drawing.kind === 'note') return `${drawing.p1.date} · ${price(drawing.p1.value)}`
  if (drawing.kind === 'position') return t('drawingsList.entry', { price: price(drawing.p1.value) })
  return `${price(drawing.p1.value)} → ${price(drawing.p2.value)}`
}

const textOf = (drawing: Drawing): string | null => ('text' in drawing && drawing.text ? drawing.text : null)

const toggled = (drawing: Drawing): Drawing => {
  if (!drawing.hidden) return { ...drawing, hidden: true }
  const { hidden: _hidden, ...shown } = drawing
  return shown as Drawing
}

const EyeIcon = ({ closed }: { closed: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
    <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z" />
    <circle cx="8" cy="8" r="1.8" />
    {closed && <path d="M2.5 13.5l11-11" strokeLinecap="round" />}
  </svg>
)

export const DrawingsList = ({ symbol, drawings, onChange }: DrawingsListProps) => {
  const t = useT()
  return (
    <Styles.Panel>
      <Styles.Title>{t('drawingsList.title', { symbol: displaySymbol(symbol) })}</Styles.Title>
      {drawings.length === 0 ? (
        <Styles.Note>{t('drawingsList.empty', { symbol: displaySymbol(symbol) })}</Styles.Note>
      ) : (
        <Styles.List>
          {drawings.map((drawing) => {
            const name = nameOf(drawing, t)
            const level = levelOf(drawing, symbol, t)
            const text = textOf(drawing)
            const tags = [drawing.pane === 'rsi' ? 'RSI' : null, drawing.currency ? 'EUR' : null].filter(Boolean).join(' · ')
            return (
              <Styles.Item key={drawing.id} $hidden={drawing.hidden === true}>
                <Styles.Swatch $color={drawing.color} />
                <Styles.Text>
                  <Styles.Name>{[name, text].filter(Boolean).join(' · ')}</Styles.Name>
                  <Styles.Detail>{[level, tags].filter(Boolean).join(' · ')}</Styles.Detail>
                </Styles.Text>
                <Styles.Action
                  type="button"
                  aria-label={t(drawing.hidden ? 'drawingsList.showItem' : 'drawingsList.hideItem', { name, level })}
                  title={t(drawing.hidden ? 'drawingsList.show' : 'drawingsList.hide')}
                  onClick={() => onChange(drawings.map((other) => (other.id === drawing.id ? toggled(other) : other)))}
                >
                  <EyeIcon closed={drawing.hidden === true} />
                </Styles.Action>
                <Styles.Action
                  type="button"
                  aria-label={t('drawingsList.deleteItem', { name, level })}
                  title={t('drawingsList.delete')}
                  onClick={() => onChange(drawings.filter((other) => other.id !== drawing.id))}
                >
                  ×
                </Styles.Action>
              </Styles.Item>
            )
          })}
        </Styles.List>
      )}
    </Styles.Panel>
  )
}
