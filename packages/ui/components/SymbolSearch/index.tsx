import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from 'react'
import { displaySymbol } from '../../../shared/symbols'
import type { SymbolInfo } from '../../../shared/types'
import { useDoji } from '../../api/DojiContext'
import { useT } from '../../i18n/LanguageContext'
import type { Translate } from '../../../shared/i18n/translate'
import * as Styles from './styles'

type SymbolSearchProps = {
  onPick: (info: SymbolInfo) => void
  onClose: () => void
  search?: (query: string) => Promise<SymbolInfo[]>
  stayOpen?: boolean
  initialQuery?: string
}

type SearchState = { status: 'idle' | 'searching' | 'done' | 'failed'; results: SymbolInfo[]; text: string }

const TYPING_PAUSE_MS = 250
const IDLE: SearchState = { status: 'idle', results: [], text: '' }

const hintFor = ({ status, results }: SearchState, added: string | null, t: Translate): string | null => {
  if (results.length > 0) return null
  if (status === 'idle' && added) return t('symbolSearch.added', { symbol: displaySymbol(added) })
  if (status === 'idle') return t('symbolSearch.idle')
  if (status === 'searching') return t('symbolSearch.searching')
  if (status === 'failed') return t('symbolSearch.failed')
  return t('symbolSearch.none')
}

export const SymbolSearch = ({ onPick, onClose, search, stayOpen = false, initialQuery = '' }: SymbolSearchProps) => {
  const doji = useDoji()
  const t = useT()
  const find = search ?? doji.searchSymbols
  const [query, setQuery] = useState(initialQuery)
  const [state, setState] = useState<SearchState>(IDLE)
  const [highlight, setHighlight] = useState(0)
  const [added, setAdded] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef(find)
  const awaitedRef = useRef(false)
  const hint = hintFor(state, added, t)

  const choose = (info: SymbolInfo) => {
    onPick(info)
    if (!stayOpen) return
    setAdded(info.symbol)
    setQuery('')
    inputRef.current?.focus()
  }

  const chooseRef = useRef(choose)

  useEffect(() => {
    searchRef.current = find
    chooseRef.current = choose
  })

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const text = query.trim()
    awaitedRef.current = false
    if (!text) {
      setState(IDLE)
      return undefined
    }
    let active = true
    setState((current) => ({ ...current, status: 'searching' }))
    const timer = setTimeout(() => {
      searchRef
        .current(text)
        .then((results) => {
          if (!active) return
          const awaited = awaitedRef.current
          awaitedRef.current = false
          setState({ status: 'done', results, text })
          setHighlight(0)
          if (awaited && results[0]) chooseRef.current(results[0])
        })
        .catch(() => {
          if (!active) return
          awaitedRef.current = false
          setState({ status: 'failed', results: [], text })
        })
    }, TYPING_PAUSE_MS)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [query])

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onClose()
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setHighlight((current) => Math.min(Math.max(current + step, 0), Math.max(state.results.length - 1, 0)))
    }
    if (event.key !== 'Enter') return
    if (state.status !== 'done' || state.text !== query.trim()) {
      awaitedRef.current = query.trim() !== '' && state.status !== 'failed'
      return
    }
    if (state.results[highlight]) choose(state.results[highlight])
  }

  const handleBackdrop = (event: MouseEvent) => {
    if (event.target === event.currentTarget) onClose()
  }

  return (
    <Styles.Backdrop data-testid="search-backdrop" onClick={handleBackdrop}>
      <Styles.Dialog role="dialog" aria-modal="true" aria-label={t('symbolSearch.dialog')} onKeyDown={handleKeyDown}>
        <Styles.Input
          ref={inputRef}
          type="text"
          placeholder={t('symbolSearch.placeholder')}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {hint && <Styles.Hint>{hint}</Styles.Hint>}
        {state.results.length > 0 && (
          <Styles.Results role="listbox">
            {state.results.map((result, index) => (
              <Styles.Result
                key={result.symbol}
                role="option"
                aria-selected={index === highlight}
                onMouseEnter={() => setHighlight(index)}
                onClick={() => choose(result)}
              >
                <Styles.ResultSymbol>{displaySymbol(result.symbol)}</Styles.ResultSymbol>
                <Styles.ResultName>{result.name}</Styles.ResultName>
                <Styles.ResultExchange>{result.exchange}</Styles.ResultExchange>
              </Styles.Result>
            ))}
          </Styles.Results>
        )}
      </Styles.Dialog>
    </Styles.Backdrop>
  )
}
