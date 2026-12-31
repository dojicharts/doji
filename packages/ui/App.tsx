import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ThemeProvider } from 'styled-components'
import { todayIso } from '../shared/dates'
import { type Language, pickLanguage, resolveLanguage } from '../shared/i18n/languages'
import { translator } from '../shared/i18n/translate'
import { symbolsOf } from '../shared/listItems'
import type { AppState, Bar, Drawing, DrawingKind, FlagColor, IndicatorAlert, Indicators, LineLook, SavedFilter, ScaleMode, SymbolInfo } from '../shared/types'
import type { GoogleStatus } from './api/client'
import { useDoji } from './api/DojiContext'
import { ChartArea } from './components/ChartArea'
import { DrawingsList } from './components/DrawingsList'
import { EarningsCalendar } from './components/EarningsCalendar'
import { FilterBar } from './components/FilterBar'
import { IndicatorAlerts } from './components/IndicatorAlerts'
import { FilterEditor } from './components/FilterEditor'
import { LeftToolbar } from './components/LeftToolbar'
import { ListPicker } from './components/ListPicker'
import { ListImportDialog } from './components/ListImportDialog'
import { AlertToasts } from './components/AlertToasts'
import { AlertHistory } from './components/AlertHistory'
import { ListResizer } from './components/ListResizer'
import { ReplayBar } from './components/ReplayBar'
import { CompanyPanel } from './components/CompanyPanel'
import { NewsPanel } from './components/NewsPanel'
import { NotesPanel } from './components/NotesPanel'
import { PanelTabs } from './components/PanelTabs'
import { PositionPanel } from './components/PositionPanel'
import { SymbolSearch } from './components/SymbolSearch'
import { DriveChoice } from './components/DriveChoice'
import { ShortcutsDialog } from './components/ShortcutsDialog'
import { NoticeToast, SignedInToast } from './components/SignedInToast'
import { TimeframePicker } from './components/TimeframePicker'
import { TopBar } from './components/TopBar'
import { UnreadableState } from './components/UnreadableState'
import { Watchlist } from './components/Watchlist'
import { earningsDay } from './domain/companyProfile'
import { configFileName, serializeConfig, summaryOfConfig } from './domain/configFile'
import { listFile } from './domain/listFiles'
import { calendarItems, earningsSoon } from './domain/earningsCalendar'
import { freshQuotes, priceWithoutSession } from './domain/liveBar'
import { newId } from './domain/newId'
import { replayBars } from './domain/replay'
import { mergeShown, visibleLines } from './domain/visibleLines'
import { euroExtended, euroLive } from './domain/euroView'
import { convertHistory, fxPairOf } from '../shared/currency'
import { tabTitle } from './domain/tabTitle'
import { newsText } from './domain/driveLook'
import { METRIC_FIELDS, allSymbols, filterItems } from './domain/filters'
import { onlyFlagged } from './domain/flags'
import { adjustLinesForSplits } from './domain/splits'
import { dateFormat, systemLanguages } from './i18n/formats'
import { LanguageProvider, useLanguage, useT } from './i18n/LanguageContext'
import { type Message, said } from './i18n/message'
import { useAccountHidden } from './hooks/useAccountHidden'
import { useAlerts, useAskToNotify } from './hooks/useAlerts'
import { useArrival } from './hooks/useArrival'
import { useCompanyProfile } from './hooks/useCompanyProfile'
import { useDriveNews } from './hooks/useDriveNews'
import { shownNotice, useDriveQuestion } from './hooks/useDriveQuestion'
import { useEarnings } from './hooks/useEarnings'
import { useFxBars } from './hooks/useFxBars'
import { useNews } from './hooks/useNews'
import { usePanelTabs } from './hooks/usePanelTabs'
import { useEarningsCalendar } from './hooks/useEarningsCalendar'
import { useWatchMetrics } from './hooks/useWatchMetrics'
import { useYahooStatus } from './hooks/useYahooStatus'
import { useHistory } from './hooks/useHistory'
import { useLivePrice } from './hooks/useLivePrice'
import { usePrefetchHistories } from './hooks/usePrefetchHistories'
import { useChartExtended, useChartQuote, useQuotes } from './hooks/useQuotes'
import { useWatchlistSort } from './hooks/useWatchlistSort'
import { useListImport } from './hooks/useListImport'
import { useNewVersion } from './hooks/useNewVersion'
import { useSaveFile } from './hooks/useSaveFile'
import { useReplay } from './hooks/useReplay'
import { useShortcuts } from './hooks/useShortcuts'
import { type Action, type Tool, activeWatchlist } from './state/appReducer'
import { type DriveReload, useAppState } from './state/useAppState'
import * as Styles from './styles'
import { GlobalStyle } from './theme/GlobalStyle'
import { themes } from './theme/tokens'

type WorkspaceProps = {
  state: AppState
  dispatch: (action: Action) => void
  notice: Message | null
  // Whether that notice is about what Google Drive did, which the account in the bar tells better.
  noticeFromDrive: boolean
  driveReload: DriveReload | null
  unsaved: boolean
  replaced: number
  refresh: () => void
  dismissNews: (seen?: boolean) => void
  saveNow: () => Promise<boolean>
}

const FETCHED_AT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }

const NO_BARS: Bar[] = []

type SearchMode = 'chart' | 'watchlist' | null

const NO_DRAWINGS: Drawing[] = []

const NO_ALERTS: IndicatorAlert[] = []

const NO_FIELDS: never[] = []

const MAX_EXTRA_QUOTES = 120

const NEW_FILTER: Omit<SavedFilter, 'id'> = { name: '', scope: 'list', conditions: [{ field: 'rsi', op: 'below', value: 30 }] }

type FilterDraft = { filter: SavedFilter; editing: boolean }

const Workspace = ({ state, dispatch, notice, noticeFromDrive, driveReload, unsaved, replaced, refresh, dismissNews, saveNow }: WorkspaceProps) => {
  const t = useT()
  const workspaceLanguage = useLanguage()
  const [tool, setTool] = useState<Tool>('cursor')
  const [searchMode, setSearchMode] = useState<SearchMode>(null)
  const [searchText, setSearchText] = useState('')
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [filterDraft, setFilterDraft] = useState<FilterDraft | null>(null)
  const panels = usePanelTabs()
  const screenshotRef = useRef<(() => void) | null>(null)
  const { saveText } = useSaveFile()
  // The rows of the list are only rendered again when what they are given changes.
  const selectSymbol = useCallback((symbol: string) => dispatch({ type: 'setSymbol', symbol }), [dispatch])
  const removeSymbol = useCallback((symbol: string) => dispatch({ type: 'removeFromWatchlist', symbol }), [dispatch])
  const flagSymbol = useCallback((symbol: string, color: FlagColor | null) => dispatch({ type: 'setFlag', symbol, color }), [dispatch])
  const list = activeWatchlist(state)
  const listSymbols = symbolsOf(list.items).map((item) => item.symbol)
  const columns = state.watchlistColumns
  const filter = state.filters.find((saved) => saved.id === state.activeFilterId) ?? null
  const everywhere = filter?.scope === 'all'
  const fields = filter?.conditions.map((condition) => condition.field) ?? NO_FIELDS
  const everySymbol = useMemo(() => allSymbols(state.watchlists), [state.watchlists])
  const scopeItems = everywhere ? everySymbol : list.items
  const scopeSymbols = symbolsOf(scopeItems).map((item) => item.symbol)
  const { metrics, loaded: metricsLoaded } = useWatchMetrics(scopeSymbols, {
    enabled: columns.some((column) => column !== 'earnings') || fields.some((field) => METRIC_FIELDS.includes(field)),
    withLevel: columns.includes('level') || fields.includes('level'),
    everyList: everywhere,
  })
  usePrefetchHistories(listSymbols)
  const today = todayIso()
  const calendarSymbols = useMemo(() => calendarItems(state.watchlists).map((item) => item.symbol), [state.watchlists])
  const wantsEarnings = columns.includes('earnings') || fields.includes('earningsDays')
  const calendar = useEarningsCalendar(calendarSymbols, calendarOpen || (everywhere && wantsEarnings))
  const listEarnings = useEarningsCalendar(listSymbols, state.earningsBadge || (!everywhere && wantsEarnings))
  const viewEarnings = everywhere ? calendar.earnings : listEarnings.earnings
  const filteredItems = filter ? filterItems(scopeItems, filter, { metrics, earnings: viewEarnings, today }) : list.items
  const extraSymbols = everywhere ? symbolsOf(filteredItems).slice(0, MAX_EXTRA_QUOTES).map((item) => item.symbol) : NO_FIELDS
  const prices = useQuotes([...new Set([...listSymbols, ...extraSymbols, state.symbol])])
  const { quotes: tracked, live, loaded: quotesLoaded } = prices
  const currentQuote = useChartQuote(state.symbol, prices)
  const { status, history: present, replayHistory, errorCode, loadingQuote, retry } = useHistory(state.symbol, currentQuote)
  const replayer = useReplay({ bars: replayHistory?.bars ?? NO_BARS, timeframe: state.timeframe, symbol: state.symbol })
  const { replay } = replayer
  const history = replay.status === 'off' ? present : replayHistory
  const quotes = useMemo(() => freshQuotes(tracked, history), [tracked, history])
  const priceOnly = priceWithoutSession(tracked[state.symbol], present)
  const selected = history && currentQuote ? quotes[state.symbol] : loadingQuote
  const livePrice = useLivePrice(history, selected)
  const extended = useChartExtended(state.symbol, prices)
  const { fired, dismiss } = useAlerts({ onFired: refresh })
  const askToNotify = useAskToNotify()
  const newVersion = useNewVersion()
  const listImport = useListImport((id, name, items) => dispatch({ type: 'createWatchlistWith', id, name, items }))
  const profile = useCompanyProfile(state.symbol, panels.open === 'company')
  const news = useNews(state.symbol, panels.open === 'news')
  const symbolEarnings = useEarnings(state.symbol)
  // Prices are asked for the rows a filter over every watchlist keeps, which are known once its data is.
  const filterLoaded =
    !everywhere || ((metricsLoaded || !fields.some((field) => METRIC_FIELDS.includes(field))) && (calendar.pending === 0 || !fields.includes('earningsDays')))
  const { shown: shownItems, sortBy } = useWatchlistSort({
    listId: list.id,
    view: everywhere ? `all:${JSON.stringify(filter.conditions)}` : 'list',
    items: scopeItems,
    visible: state.onlyFlagged ? onlyFlagged(filteredItems, state.flags) : filteredItems,
    sort: state.watchlistSort,
    quotes,
    extras: { metrics, earnings: viewEarnings, flags: state.flags, holdings: state.holdings },
    loaded: {
      quotes: quotesLoaded && filterLoaded,
      metrics: metricsLoaded,
      earnings: (everywhere ? calendar : listEarnings).pending === 0,
    },
    onSort: (sort) => dispatch({ type: 'setWatchlistSort', sort }),
  })
  const shownSymbols = symbolsOf(shownItems).map((item) => item.symbol)
  const soon = useMemo(() => earningsSoon(listEarnings.earnings, today), [listEarnings.earnings, today])
  const drawings = state.lines[state.symbol] ?? NO_DRAWINGS
  const symbolAlerts = state.indicatorAlerts[state.symbol] ?? NO_ALERTS
  const toggleList = () => dispatch({ type: 'setListHidden', on: !state.listHidden })
  const openSearch = (text: string) => {
    setSearchText(text)
    setSearchMode('chart')
  }
  const { changeDrawings, forgetDrawings } = useShortcuts({
    symbol: state.symbol,
    drawings,
    symbols: shownSymbols,
    dispatch,
    onTool: setTool,
    onToggleList: toggleList,
    onHelp: () => setShortcutsOpen(true),
    onSearch: openSearch,
  })

  useEffect(() => {
    forgetDrawings()
  }, [replaced, forgetDrawings])

  const drive = useDriveQuestion(replaced, dismissNews)
  const arrival = useArrival()
  const toldBySettings = useCallback(
    (told: GoogleStatus) => {
      drive.told(told)
      arrival.told(told)
    },
    [drive.told, arrival.told],
  )
  const driveNews = useDriveNews(drive.status, driveReload)
  const newsSeen = useCallback(() => {
    driveNews.seen()
    dismissNews(true)
  }, [driveNews.seen, dismissNews])
  const account = useAccountHidden()
  const barShowsDrive = drive.status?.configured === true && !account.hidden
  const saidByAccount = barShowsDrive && noticeFromDrive
  // The question left unanswered by closing its window, which stays in the menu of the account and in Settings.
  const [dismissedChoice, setDismissedChoice] = useState<string | null>(null)
  const choice = drive.status?.sync === 'choose' ? drive.status.choice : null
  const asked = choice && choice.id !== dismissedChoice ? choice : null
  const toldNews = driveNews.toast ? driveNews.news : null

  useLayoutEffect(() => {
    const bars = history?.info.symbol === state.symbol ? history.bars : []
    document.title = tabTitle(state.symbol, selected ?? null, bars, priceOnly)
  }, [history, selected, state.symbol, priceOnly])

  useEffect(() => {
    if (!history || history.info.symbol !== state.symbol) return
    const adjusted = adjustLinesForSplits(state.lines[state.symbol] ?? [], history.splits)
    if (adjusted.changed) dispatch({ type: 'setLines', symbol: state.symbol, lines: adjusted.lines })
  }, [history, state.symbol, state.lines, dispatch])

  const fx = state.chart.currency === 'EUR' && history?.info.symbol === state.symbol ? fxPairOf(history.currency) : null
  const fxRates = useFxBars(fx?.pair ?? null)
  const fxBars = fxRates.bars
  const fxNotice: Message | null = fx && fxRates.failed ? { key: 'app.fxFailed' } : null
  const yahoo = useYahooStatus()
  const yahooNotice: Message | null = yahoo && !yahoo.answering ? { key: yahoo.backup ? 'app.yahooDown.backup' : 'app.yahooDown.saved' } : null
  const viewed = useMemo(() => (history && fx && fxBars ? convertHistory(history, fxBars, fx.factor) : history), [history, fx?.pair, fx?.factor, fxBars])
  const inEuros = viewed !== history
  const viewCurrency = inEuros ? 'EUR' : 'original'
  const shownLines = useMemo(() => visibleLines(drawings, viewCurrency, state.drawingsHidden), [drawings, viewCurrency, state.drawingsHidden])
  const replayAt = replay.status === 'on' ? replay.cutoff : null
  const shownHistory = useMemo(
    () => (viewed && replayAt ? { ...viewed, bars: replayBars(viewed.bars, replayAt) } : viewed),
    [viewed, replayAt],
  )
  const shownLive = inEuros && fx && fxBars ? euroLive(livePrice, fxBars, fx.factor) : livePrice
  const shownExtended = inEuros && fx && fxBars ? euroExtended(extended, fxBars, fx.factor) : extended
  const historyNotice = history?.stale
    ? Number.isFinite(Date.parse(history.fetchedAt))
      ? t('chart.dataStale', { date: dateFormat(workspaceLanguage, FETCHED_AT).format(new Date(history.fetchedAt)) })
      : t('chart.dataSaved')
    : history?.source && t('chart.dataFromBackup', { source: history.source })
  const chartProps = {
    symbol: state.symbol,
    status: history ? 'ready' : status,
    history: shownHistory,
    errorCode,
    indicators: state.indicators,
    settings: state.chart,
    loadingPrice: replay.status === 'off' ? loadingQuote?.price : undefined,
    live: replay.status === 'off' ? shownLive : null,
    extended: replay.status === 'off' ? shownExtended : null,
    asOf: replayAt,
    onPickBar: replay.status === 'picking' ? replayer.pick : undefined,
    lines: shownLines,
    tool,
    onLinesChange: (shown: Drawing[]) => changeDrawings(mergeShown(drawings, shownLines, shown, viewCurrency)),
    looks: state.lineLooks,
    onLook: (kind: DrawingKind, look: LineLook) => dispatch({ type: 'rememberLook', kind, look }),
    onToolDone: () => setTool('cursor'),
    onScale: (scale: ScaleMode) => dispatch({ type: 'setChart', chart: { ...state.chart, scale } }),
    onRetry: retry,
    holding: inEuros ? undefined : state.holdings[state.symbol],
    currency: quotes[state.symbol]?.currency,
    inEuros,
    locked: state.drawingsLocked,
    onIndicators: (indicators: Indicators) => dispatch({ type: 'setIndicators', indicators }),
  }

  const configNow = useMemo(() => summaryOfConfig(state), [state])

  const handlePick = (info: SymbolInfo) => {
    if (searchMode === 'watchlist') {
      dispatch({ type: 'addToWatchlist', info })
      return
    }
    dispatch({ type: 'setSymbol', symbol: info.symbol })
    setSearchMode(null)
  }

  return (
    <Styles.Layout $listWidth={state.listWidth} $list={!state.listHidden}>
      <Styles.Top>
        <TopBar
          symbol={state.symbol}
          timeframe={state.timeframe}
          theme={state.theme}
          language={state.language}
          indicators={state.indicators}
          notice={said(t, shownNotice(saidByAccount ? null : notice, saidByAccount ? false : unsaved, barShowsDrive ? null : drive.notice, yahooNotice ?? fxNotice))}
          update={newVersion.version ? { version: newVersion.version, restarting: newVersion.restarting, onRestart: newVersion.restart, onDismiss: newVersion.dismiss } : null}
          drive={{ status: drive.status, news: driveNews.news, onSeen: newsSeen }}
          accountHidden={account.hidden}
          onAccountHidden={account.setHidden}
          driveAsking={drive.asking}
          onDriveStatus={toldBySettings}
          onSaveNow={saveNow}
          onOpenSearch={() => openSearch('')}
          onTimeframe={(timeframe) => dispatch({ type: 'setTimeframe', timeframe })}
          onTheme={(theme) => dispatch({ type: 'setTheme', theme })}
          onLanguage={(language) => dispatch({ type: 'setLanguage', language })}
          onIndicators={(indicators) => dispatch({ type: 'setIndicators', indicators })}
          chart={state.chart}
          onChart={(chart) => dispatch({ type: 'setChart', chart })}
          onScreenshot={() => screenshotRef.current?.()}
          onOpenCalendar={() => setCalendarOpen(true)}
          onReplay={replay.status === 'off' ? replayer.start : replayer.exit}
          replaying={replay.status !== 'off'}
          onExportConfig={() => saveText(serializeConfig(state), configFileName(todayIso()))}
          configNow={configNow}
          onImportConfig={(config) => {
            forgetDrawings()
            dispatch({ type: 'importConfig', config })
          }}
          split={state.secondChart !== null}
          onSplit={() => dispatch({ type: 'toggleSecondChart' })}
          shareHoldings={state.shareHoldings}
          onShareHoldings={(on) => dispatch({ type: 'setShareHoldings', on })}
          listHidden={state.listHidden}
          onToggleList={toggleList}
          onShowShortcuts={() => setShortcutsOpen(true)}
          armedAlerts={symbolAlerts.filter((alert) => alert.armed).length}
          alerts={
            <>
              <IndicatorAlerts
                symbol={state.symbol}
                alerts={symbolAlerts}
                averages={state.indicators.sma}
                onAdd={(draft) => {
                  askToNotify()
                  dispatch({ type: 'addIndicatorAlert', symbol: state.symbol, alert: { ...draft, id: newId() } })
                }}
                onArm={(id, armed) => {
                  if (armed) askToNotify()
                  dispatch({ type: 'armIndicatorAlert', symbol: state.symbol, id, armed })
                }}
                onRemove={(id) => dispatch({ type: 'removeIndicatorAlert', symbol: state.symbol, id })}
              />
              <AlertHistory
                events={state.alertHistory}
                onPick={(symbol) => dispatch({ type: 'setSymbol', symbol })}
                onClear={() => dispatch({ type: 'clearAlertHistory' })}
              />
            </>
          }
        />
      </Styles.Top>
      <Styles.Tools>
        <LeftToolbar
          tool={tool}
          onTool={setTool}
          hidden={state.drawingsHidden}
          onHidden={(on) => dispatch({ type: 'setDrawingsHidden', on })}
          locked={state.drawingsLocked}
          onLocked={(on) => dispatch({ type: 'setDrawingsLocked', on })}
          drawingsList={<DrawingsList symbol={state.symbol} drawings={drawings} onChange={changeDrawings} />}
        />
      </Styles.Tools>
      <Styles.Chart>
        {historyNotice && <Styles.HistoryNotice role="status">{historyNotice}</Styles.HistoryNotice>}
        <Styles.Panes>
          <Styles.Pane>
            <ChartArea {...chartProps} timeframe={state.timeframe} screenshotRef={screenshotRef} />
          </Styles.Pane>
          {state.secondChart && (
            <Styles.Pane $second>
              <ChartArea {...chartProps} timeframe={state.secondChart} viewId="second" />
              <TimeframePicker
                label={t('app.secondChartTimeframe')}
                value={state.secondChart}
                onChange={(timeframe) => dispatch({ type: 'setSecondChart', timeframe })}
              />
            </Styles.Pane>
          )}
        </Styles.Panes>
        <AlertToasts fired={fired} onDismiss={dismiss}>
          {/* Nothing at all, and not a list of nothings, while there is no notice: the stack lays itself out by that. */}
          {(arrival.email || toldNews) && (
            <>
              {arrival.email && <SignedInToast email={arrival.email} onDismiss={arrival.dismiss} />}
              {toldNews && <NoticeToast text={newsText(t, toldNews)} onDismiss={newsSeen} />}
            </>
          )}
        </AlertToasts>
        {replay.status !== 'off' && (
          <ReplayBar
            replay={replay}
            onPickAgain={replayer.start}
            onStep={replayer.step}
            onTogglePlay={replayer.togglePlay}
            onSpeed={replayer.setSpeed}
            onExit={replayer.exit}
          />
        )}
      </Styles.Chart>
      {!state.listHidden && (
        <Styles.List>
          <ListResizer
            width={state.listWidth}
            extraColumns={columns.length}
            onResize={(width) => dispatch({ type: 'setListWidth', width })}
          />
          <Watchlist
            items={shownItems}
            sort={state.watchlistSort}
            onSort={sortBy}
            header={
              <ListPicker
                lists={state.watchlists}
                activeId={list.id}
                onSelect={(id) => dispatch({ type: 'selectWatchlist', id })}
                onCreate={(name) => dispatch({ type: 'createWatchlist', id: newId(), name })}
                onRename={(id, name) => dispatch({ type: 'renameWatchlist', id, name })}
                onDelete={(id) => dispatch({ type: 'deleteWatchlist', id })}
                onDuplicate={(id) => dispatch({ type: 'duplicateWatchlist', id, newId: newId() })}
                onIcon={(id, icon) => dispatch({ type: 'setWatchlistIcon', id, icon })}
                onImport={(file) => void listImport.start(file)}
                onExport={(format) => {
                  const exported = listFile(list, format)
                  saveText(exported.text, exported.name, exported.type)
                }}
              />
            }
            quotes={quotes}
            live={live}
            activeSymbol={state.symbol}
            priceOnly={priceOnly}
            onSelect={selectSymbol}
            onRemove={removeSymbol}
            onMove={(from, to) => dispatch({ type: 'moveInWatchlist', from, to })}
            onAdd={() => setSearchMode('watchlist')}
            onAddSection={(title) => dispatch({ type: 'addSection', id: newId(), title })}
            onRenameSection={(id, title) => dispatch({ type: 'renameSection', id, title })}
            onRemoveSection={(id) => dispatch({ type: 'removeSection', id })}
            earningsSoon={state.earningsBadge ? soon : undefined}
            columns={columns}
            onColumns={(picked) => dispatch({ type: 'setWatchlistColumns', columns: picked })}
            metrics={metrics}
            earnings={viewEarnings}
            filtered={filter ? filter.scope : null}
            holdings={state.holdings}
            filter={
              <FilterBar
                filters={state.filters}
                active={filter}
                shown={symbolsOf(shownItems).length}
                total={scopeSymbols.length}
                onApply={(id) => dispatch({ type: 'applyFilter', id })}
                onNew={() => setFilterDraft({ filter: { ...NEW_FILTER, id: newId() }, editing: false })}
                onEdit={() => filter && setFilterDraft({ filter, editing: true })}
                onSaveAsList={() => {
                  if (!filter) return
                  dispatch({ type: 'createWatchlistWith', id: newId(), name: filter.name, items: symbolsOf(shownItems) })
                  dispatch({ type: 'applyFilter', id: null })
                }}
              />
            }
            flags={state.flags}
            onFlag={flagSymbol}
            onlyFlagged={state.onlyFlagged}
            onOnlyFlagged={(on) => dispatch({ type: 'setOnlyFlagged', on })}
          />
          <PanelTabs
            symbol={state.symbol}
            open={panels.open}
            onToggle={panels.toggle}
            height={panels.open ? panels.heightOf(panels.open) : undefined}
            onHeight={(height) => panels.open && panels.setHeight(panels.open, height)}
            marks={{ position: state.holdings[state.symbol] !== undefined, notes: (state.notes[state.symbol] ?? '').length > 0 }}
          >
            {panels.open === 'position' && (
              <PositionPanel
                symbol={state.symbol}
                holding={state.holdings[state.symbol]}
                price={quotes[state.symbol]?.price ?? null}
                currency={quotes[state.symbol]?.currency}
                onChange={(holding) => dispatch({ type: 'setHolding', symbol: state.symbol, holding })}
              />
            )}
            {panels.open === 'company' && (
              <CompanyPanel symbol={state.symbol} profile={profile} nextEarnings={earningsDay(symbolEarnings, workspaceLanguage)} />
            )}
            {panels.open === 'news' && <NewsPanel symbol={state.symbol} news={news} now={Date.now()} />}
            {panels.open === 'notes' && (
              <NotesPanel
                symbol={state.symbol}
                text={state.notes[state.symbol] ?? ''}
                onChange={(text) => dispatch({ type: 'setNote', symbol: state.symbol, text })}
              />
            )}
          </PanelTabs>
        </Styles.List>
      )}
      {searchMode && (
        <SymbolSearch
          onPick={handlePick}
          onClose={() => setSearchMode(null)}
          stayOpen={searchMode === 'watchlist'}
          initialQuery={searchMode === 'chart' ? searchText : ''}
        />
      )}
      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
      {listImport.progress && <ListImportDialog progress={listImport.progress} onClose={listImport.close} />}
      {filterDraft && (
        <FilterEditor
          filter={filterDraft.filter}
          editing={filterDraft.editing}
          onSave={(saved) => {
            dispatch({ type: 'saveFilter', filter: saved })
            setFilterDraft(null)
          }}
          onDelete={(id) => {
            dispatch({ type: 'deleteFilter', id })
            setFilterDraft(null)
          }}
          onClose={() => setFilterDraft(null)}
        />
      )}
      {calendarOpen && (
        <EarningsCalendar
          lists={state.watchlists}
          earnings={calendar.earnings}
          pending={calendar.pending}
          today={today}
          badge={state.earningsBadge}
          onBadge={(on) => dispatch({ type: 'setEarningsBadge', on })}
          onPick={(symbol) => dispatch({ type: 'setSymbol', symbol })}
          onClose={() => setCalendarOpen(false)}
        />
      )}
      {/* Last, so that it lies over any other window: nothing syncs until it is answered. */}
      {asked && drive.status?.email && (
        <DriveChoice email={drive.status.email} choice={asked} onClose={setDismissedChoice} told={toldBySettings} />
      )}
    </Styles.Layout>
  )
}

export const App = () => {
  const {
    state,
    dispatch,
    loadFailed,
    problem,
    repair,
    repairing,
    repairFailed,
    notice,
    noticeFromDrive,
    driveReload,
    unsaved,
    retry,
    replaced,
    refresh,
    dismissNews,
    saveNow,
  } = useAppState()
  const { desktop } = useDoji()
  const language: Language = state ? resolveLanguage(state.language, systemLanguages()) : pickLanguage(systemLanguages())
  const t = translator(language)

  useEffect(() => {
    document.documentElement.lang = language
  }, [language])

  useEffect(() => {
    desktop?.menuTexts({ open: t('native.menu.open'), quit: t('native.menu.quit') }).catch(() => undefined)
    // The title keeps its {version}, which the app fills in when it notifies.
    desktop?.updates
      ?.texts({ title: t('update.ready'), installed: t('native.update.installed'), onQuit: t('native.update.onQuit'), password: t('native.update.password') })
      .catch(() => undefined)
  }, [desktop, t])

  const screen = () => {
    if (problem) {
      return (
        <ThemeProvider theme={themes.doji}>
          <GlobalStyle />
          <UnreadableState problem={problem} busy={repairing} failed={repairFailed} onRepair={repair} />
        </ThemeProvider>
      )
    }

    if (loadFailed) {
      return (
        <ThemeProvider theme={themes.doji}>
          <GlobalStyle />
          <Styles.FullScreen>
            <Styles.Message>
              {t('app.loadFailed')}
              <Styles.ActionButton type="button" onClick={retry}>
                {t('app.retry')}
              </Styles.ActionButton>
            </Styles.Message>
          </Styles.FullScreen>
        </ThemeProvider>
      )
    }

    if (!state) return null

    return (
      <ThemeProvider theme={themes[state.theme]}>
        <GlobalStyle />
        <Workspace
          state={state}
          dispatch={dispatch}
          notice={notice}
          noticeFromDrive={noticeFromDrive}
          driveReload={driveReload}
          unsaved={unsaved}
          replaced={replaced}
          refresh={refresh}
          dismissNews={dismissNews}
          saveNow={saveNow}
        />
      </ThemeProvider>
    )
  }

  return <LanguageProvider language={language}>{screen()}</LanguageProvider>
}
