import { displaySymbol } from '../../../shared/symbols'
import type { NewsItem } from '../../../shared/types'
import { timeAgo } from '../../domain/timeAgo'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type NewsPanelProps = {
  symbol: string
  open: boolean
  news: NewsItem[] | null | undefined
  now: number
  onToggle: () => void
}

const Headlines = ({ symbol, news, now }: Pick<NewsPanelProps, 'symbol' | 'news' | 'now'>) => {
  const t = useT()
  if (news === undefined) return <Styles.Note>{t('news.loading')}</Styles.Note>
  if (news === null) return <Styles.Note>{t('news.failed')}</Styles.Note>
  if (news.length === 0) return <Styles.Note>{t('news.none', { symbol: displaySymbol(symbol) })}</Styles.Note>
  return (
    <Styles.List>
      {news.map((item) => (
        <li key={item.id}>
          <Styles.Headline href={item.url} target="_blank" rel="noreferrer">
            {item.title}
          </Styles.Headline>
          <Styles.Meta>{[item.publisher, timeAgo(item.time, now, t)].filter(Boolean).join(' · ')}</Styles.Meta>
        </li>
      ))}
    </Styles.List>
  )
}

export const NewsPanel = ({ symbol, open, news, now, onToggle }: NewsPanelProps) => {
  const t = useT()
  const shown = displaySymbol(symbol)

  return (
    <Styles.Panel>
      <Styles.Toggle type="button" aria-label={t('news.toggle', { symbol: shown })} aria-expanded={open} onClick={onToggle}>
        <Styles.Label>{t('news.title')}</Styles.Label>
        <Styles.Muted>{shown}</Styles.Muted>
        <Styles.Chevron $open={open}>▲</Styles.Chevron>
      </Styles.Toggle>
      {open && (
        <Styles.Body>
          <Headlines symbol={symbol} news={news} now={now} />
        </Styles.Body>
      )}
    </Styles.Panel>
  )
}
