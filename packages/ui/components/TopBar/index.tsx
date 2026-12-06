import { type KeyboardEvent as ReactKeyboardEvent, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { MAX_SMAS, SMA_MAX_LENGTH, SMA_MIN_LENGTH } from '../../../shared/limits'
import type { LanguageChoice } from '../../../shared/i18n/languages'
import type { MessageKey } from '../../../shared/i18n/translate'
import { displaySymbol } from '../../../shared/symbols'
import type { AppState, ChartSettings, ChartType, Indicators, SmaConfig, ThemeName, Timeframe } from '../../../shared/types'
import type { ConfigSummary } from '../../domain/configFile'
import { type DriveNews, driveLook } from '../../domain/driveLook'
import { newId } from '../../domain/newId'
import { SMA_WIDTHS, addSma } from '../../domain/smaConfig'
import { useT } from '../../i18n/LanguageContext'
import type { GoogleStatus } from '../../api/client'
import { SPACE, THEME_OPTIONS, themes } from '../../theme/tokens'
import { ColorPalette } from '../ColorPalette'
import { Logo } from '../Logo'
import { AccountControl } from './AccountControl'
import { AiPanel } from './AiPanel'
import { ConfigPanel } from './ConfigPanel'
import { BackupPanel } from './BackupPanel'
import { GooglePanel } from './GooglePanel'
import { LanguagePanel } from './LanguagePanel'
import { TelegramPanel } from './TelegramPanel'
import { StartAtLogin } from './StartAtLogin'
import { StudiesPanel } from './StudiesPanel'
import { NumberField } from './NumberField'
import { ChartMenu } from './ChartMenu'
import { ChoiceMenu } from './ChoiceMenu'
import { AreaIcon, BarsIcon, BaselineIcon, CandlesIcon, CaretIcon, LineIcon } from './chartIcons'
import { moveInMenu, stopsOf } from './menuKeys'
import * as Styles from './styles'

type TopBarProps = {
  symbol: string
  timeframe: Timeframe
  theme: ThemeName
  language: LanguageChoice
  indicators: Indicators
  notice: string | null
  driveAsking?: boolean
  onDriveStatus?: (status: GoogleStatus) => void
  // How Google Drive stands, for the account at the end of the bar, and what it did to the settings, not seen yet.
  drive?: { status: GoogleStatus | null; news: DriveNews | null; onSeen: () => void }
  accountHidden?: boolean
  onAccountHidden?: (on: boolean) => void
  // Saves what is pending, as signing in to Google asks before leaving the page.
  onSaveNow?: () => Promise<boolean>
  onOpenSearch: () => void
  onTimeframe: (timeframe: Timeframe) => void
  onTheme: (theme: ThemeName) => void
  onLanguage: (language: LanguageChoice) => void
  onIndicators: (indicators: Indicators) => void
  chart: ChartSettings
  onChart: (chart: ChartSettings) => void
  onScreenshot: () => void
  onOpenCalendar?: () => void
  onReplay?: () => void
  replaying?: boolean
  onExportConfig: () => void
  onImportConfig: (config: AppState) => void
  configNow: ConfigSummary
  shareHoldings?: boolean
  onShareHoldings?: (on: boolean) => void
  listHidden?: boolean
  onToggleList?: () => void
  onShowShortcuts?: () => void
  alerts?: ReactNode
  armedAlerts?: number
  split: boolean
  onSplit: () => void
}

const toggleKind = (item: SmaConfig): SmaConfig => {
  const { kind, ...simple } = item
  return kind === 'ema' ? simple : { ...simple, kind: 'ema' }
}

const TIMEFRAMES: Timeframe[] = ['D', 'W', 'M']
const RSI_MIN_LENGTH = 2
const RSI_MAX_LENGTH = 100

const CHART_TYPES: [ChartType, MessageKey, () => ReactNode][] = [
  ['candles', 'topBar.type.candles', CandlesIcon],
  ['bars', 'topBar.type.bars', BarsIcon],
  ['line', 'topBar.type.line', LineIcon],
  ['area', 'topBar.type.area', AreaIcon],
  ['baseline', 'topBar.type.baseline', BaselineIcon],
]

type MenuName = 'type' | 'indicators' | 'chart' | 'config' | 'theme' | 'alerts' | 'account'

type Popup = 'dialog' | 'menu'

const KEYBOARD_MENUS: MenuName[] = ['type', 'theme', 'indicators', 'chart', 'config']

const LEFT_ANCHORED: MenuName[] = ['type', 'indicators', 'chart', 'config']

const CameraIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M2.5 6h2.7l1.1-1.8h5.4L12.8 6h2.7v8h-13z" strokeLinejoin="round" />
    <circle cx="9" cy="9.8" r="2.6" />
  </svg>
)

const ReplayIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M8.5 5L4 9l4.5 4V5zM14 5L9.5 9l4.5 4V5z" strokeLinejoin="round" />
  </svg>
)

const BellIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M5 12.5V8.5a4 4 0 0 1 8 0v4l1.2 1.5H3.8z" strokeLinejoin="round" />
    <path d="M7.5 15.5a1.6 1.6 0 0 0 3 0" strokeLinecap="round" />
  </svg>
)

const CalendarIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M3 4.5h12v10.5H3zM3 7.5h12M6 3v3M12 3v3" strokeLinejoin="round" strokeLinecap="round" />
    <path d="M7.6 12.2h2.8M7.6 10.2h2.8M7.6 10.2v4" strokeLinecap="round" />
  </svg>
)

const SplitIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M2.5 3.5h13v11h-13zM9 3.5v11" strokeLinejoin="round" />
  </svg>
)

const PanelIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M2.5 3.5h13v11h-13zM11.5 3.5v11" strokeLinejoin="round" />
  </svg>
)

const SearchIcon = () => (
  <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <circle cx="8" cy="8" r="5" />
    <path d="M12 12l4 4" strokeLinecap="round" />
  </svg>
)

const PaletteIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M9 2.5a6.5 6.5 0 1 0 0 13c1 0 1.4-.6 1.4-1.3 0-.9-.8-1.2-.8-2 0-.7.6-1.2 1.3-1.2h1.6a3 3 0 0 0 3-3C15.5 4.9 12.6 2.5 9 2.5z" strokeLinejoin="round" />
    <circle cx="5.6" cy="8.6" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="7.6" cy="5.6" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="11.2" cy="5.6" r="0.9" fill="currentColor" stroke="none" />
  </svg>
)

export const TopBar = ({
  symbol,
  timeframe,
  theme,
  language,
  indicators,
  notice,
  driveAsking,
  onDriveStatus,
  drive,
  accountHidden = false,
  onAccountHidden,
  onSaveNow,
  onOpenSearch,
  onTimeframe,
  onTheme,
  onLanguage,
  onIndicators,
  chart,
  onChart,
  onScreenshot,
  onOpenCalendar,
  onReplay,
  replaying = false,
  onExportConfig,
  onImportConfig,
  configNow,
  shareHoldings = false,
  onShareHoldings,
  listHidden = false,
  onToggleList,
  onShowShortcuts,
  alerts,
  armedAlerts = 0,
  split,
  onSplit,
}: TopBarProps) => {
  const t = useT()
  const [openMenu, setOpenMenu] = useState<MenuName | null>(null)
  const [styleOpenId, setStyleOpenId] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const themeRef = useRef<HTMLDivElement>(null)
  const alertsRef = useRef<HTMLDivElement>(null)
  const pinRef = useRef<HTMLDivElement>(null)
  const wordRef = useRef<HTMLButtonElement>(null)
  const openMenuRef = useRef<HTMLDivElement>(null)
  const focusAt = useRef<'first' | 'last'>('first')
  const triggerRefs: Record<MenuName, RefObject<HTMLButtonElement | null>> = {
    type: useRef<HTMLButtonElement>(null),
    theme: useRef<HTMLButtonElement>(null),
    indicators: useRef<HTMLButtonElement>(null),
    chart: useRef<HTMLButtonElement>(null),
    config: useRef<HTMLButtonElement>(null),
    alerts: useRef<HTMLButtonElement>(null),
    account: useRef<HTMLButtonElement>(null),
  }
  const account = driveLook(t, drive?.status ?? null, drive?.news ?? null)
  const showsAccount = account.look !== 'none' && !accountHidden
  // How Google Drive stands in words, which only its problems have.
  const words = showsAccount ? account.word : null
  // The change of Drive that the menu of the account has shown, if any.
  const shownNews = useRef<number | null>(null)
  const lastMenu = useRef<MenuName | null>(null)
  const noteNews = useCallback((rev: number) => {
    shownNews.current = rev
  }, [])

  // News shown by the menu of the account are seen once it closes: opening it is not enough, as a redraw could take
  // them unread. Settings shows them at its end, often out of sight, so closing it says nothing about them.
  useEffect(() => {
    const was = lastMenu.current
    lastMenu.current = openMenu
    if (was === openMenu || was !== 'account') return
    const rev = shownNews.current
    shownNews.current = null
    if (rev !== null && rev === drive?.news?.rev) drive.onSeen()
  }, [openMenu, drive])

  useEffect(() => {
    if (!showsAccount && openMenu === 'account') setOpenMenu(null)
  }, [showsAccount, openMenu])

  useEffect(() => {
    if (!openMenu) return undefined
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (openMenuRef.current?.contains(document.activeElement)) triggerRefs[openMenu].current?.focus()
      setOpenMenu(null)
    }
    const closeOnOutside = (event: PointerEvent) => {
      const target = event.target as Node
      const inside = [menuRef, themeRef, alertsRef, pinRef, wordRef].some((ref) => ref.current?.contains(target))
      if (!inside) setOpenMenu(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    window.addEventListener('pointerdown', closeOnOutside)
    return () => {
      window.removeEventListener('keydown', closeOnEscape)
      window.removeEventListener('pointerdown', closeOnOutside)
    }
  }, [openMenu])

  const focusIn = (panel: HTMLElement | null, where: 'first' | 'last') => {
    if (!panel) return
    const stops = stopsOf(panel)
    const checked = where === 'first' ? panel.querySelector<HTMLElement>('[aria-checked="true"]') : null
    ;(checked ?? (where === 'first' ? stops[0] : stops.at(-1)))?.focus()
  }

  useLayoutEffect(() => {
    const panel = openMenuRef.current
    if (!openMenu || !panel || !LEFT_ANCHORED.includes(openMenu)) return
    const over = panel.getBoundingClientRect().right - (document.documentElement.clientWidth - SPACE.sm)
    if (over > 0) panel.style.left = `${-over}px`
  }, [openMenu])

  useEffect(() => {
    if (!openMenu || !KEYBOARD_MENUS.includes(openMenu)) return
    const where = focusAt.current
    focusAt.current = 'first'
    focusIn(openMenuRef.current, where)
  }, [openMenu])

  const toggleMenu = (name: MenuName) => setOpenMenu((current) => (current === name ? null : name))

  const closeAndReturn = (name: MenuName) => {
    setOpenMenu(null)
    triggerRefs[name].current?.focus()
  }

  const pickTheme = (name: ThemeName) => {
    onTheme(name)
    closeAndReturn('theme')
  }

  const pickType = (type: ChartType) => {
    onChart({ ...chart, type })
    closeAndReturn('type')
  }

  const triggerProps = (name: Exclude<MenuName, 'alerts' | 'account'>, popup: Popup) => ({
    ref: triggerRefs[name],
    type: 'button' as const,
    'aria-haspopup': popup,
    'aria-expanded': openMenu === name,
    onClick: () => toggleMenu(name),
    onKeyDown: (event: ReactKeyboardEvent) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      const where = event.key === 'ArrowUp' ? 'last' : 'first'
      if (openMenu === name) return focusIn(openMenuRef.current, where)
      focusAt.current = where
      setOpenMenu(name)
    },
  })

  const panelProps = (label: string) => ({
    ref: openMenuRef,
    $width: 280,
    role: 'dialog' as const,
    'aria-label': label,
    onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => moveInMenu(event, event.currentTarget),
  })

  const setRsi = (patch: Partial<Indicators['rsi']>) => onIndicators({ ...indicators, rsi: { ...indicators.rsi, ...patch } })

  const setSma = (sma: SmaConfig[]) => onIndicators({ ...indicators, sma })

  const patchSma = (id: string, patch: Partial<SmaConfig>) =>
    setSma(indicators.sma.map((item) => (item.id === id ? { ...item, ...patch } : item)))

  const handleAddSma = () => {
    const next = addSma(indicators.sma, newId)
    if (next !== indicators.sma) setSma(next)
  }

  const hideFromMenu = (on: boolean) => {
    setOpenMenu(null)
    onAccountHidden?.(on)
    triggerRefs.config.current?.focus()
  }

  // Of Google Drive, the same in the menu of the account and in Settings.
  const driveProps = {
    asking: driveAsking,
    told: onDriveStatus,
    saveFirst: onSaveNow,
    news: drive?.news,
    onSeen: drive?.onSeen,
  }

  return (
    <Styles.Bar $account={showsAccount}>
      <Styles.Main $account={showsAccount}>
        <Styles.Brand aria-label="doji" title="doji">
          <Logo size={22} />
        </Styles.Brand>
        <Styles.SymbolButton type="button" aria-label={displaySymbol(symbol)} onClick={onOpenSearch}>
          <SearchIcon />
          {displaySymbol(symbol)}
        </Styles.SymbolButton>
        <Styles.Divider />
        {TIMEFRAMES.map((option) => (
          <Styles.Button
            key={option}
            type="button"
            aria-pressed={option === timeframe}
            $active={option === timeframe}
            onClick={() => onTimeframe(option)}
          >
            {t(`topBar.timeframe.${option}`)}
          </Styles.Button>
        ))}
        <Styles.Button
          type="button"
          title={t('topBar.split.title')}
          aria-label={t('topBar.split.label')}
          aria-pressed={split}
          $active={split}
          onClick={onSplit}
        >
          <SplitIcon />
        </Styles.Button>
        <Styles.Divider />
        <Styles.Menus ref={menuRef}>
        <Styles.MenuAnchor>
          <Styles.Button {...triggerProps('type', 'menu')} aria-label={t('topBar.chartType')} title={t('topBar.chartType')}>
            {CHART_TYPES.find(([type]) => type === chart.type)?.[2]()}
            <Styles.Caret>
              <CaretIcon />
            </Styles.Caret>
          </Styles.Button>
          {openMenu === 'type' && (
            <ChoiceMenu
              panelRef={openMenuRef}
              label={t('topBar.chartType')}
              value={chart.type}
              onPick={pickType}
              onClose={() => closeAndReturn('type')}
              options={CHART_TYPES.map(([value, label, Icon]) => ({ value, label: t(label), adornment: <Icon /> }))}
            />
          )}
        </Styles.MenuAnchor>
        <Styles.MenuAnchor>
          <Styles.Button {...triggerProps('indicators', 'dialog')}>
            {t('topBar.indicators')}
            <Styles.Caret>
              <CaretIcon />
            </Styles.Caret>
          </Styles.Button>
          {openMenu === 'indicators' && (
            <Styles.Menu {...panelProps(t('topBar.indicators'))}>
              <Styles.MenuRow>
                <input
                  type="checkbox"
                  checked={indicators.volume.visible}
                  onChange={(event) => onIndicators({ ...indicators, volume: { visible: event.target.checked } })}
                />
                <Styles.RowLabel>{t('topBar.volume')}</Styles.RowLabel>
              </Styles.MenuRow>
              {indicators.volume.visible && (
                <Styles.MenuRow $indented>
                  <input
                    type="checkbox"
                    checked={indicators.volumeMa.visible}
                    onChange={(event) =>
                      onIndicators({ ...indicators, volumeMa: { ...indicators.volumeMa, visible: event.target.checked } })
                    }
                  />
                  <Styles.RowLabel>{t('topBar.volumeMa')}</Styles.RowLabel>
                </Styles.MenuRow>
              )}
              {indicators.volume.visible && indicators.volumeMa.visible && (
                <Styles.MenuItem $indented>
                  <Styles.RowLabel>{t('topBar.length')}</Styles.RowLabel>
                  <NumberField
                    label={t('topBar.volumeMaLength')}
                    value={indicators.volumeMa.length}
                    min={SMA_MIN_LENGTH}
                    max={SMA_MAX_LENGTH}
                    onChange={(length) => onIndicators({ ...indicators, volumeMa: { ...indicators.volumeMa, length } })}
                  />
                </Styles.MenuItem>
              )}
              <Styles.MenuRow>
                <input
                  type="checkbox"
                  checked={indicators.rsi.visible}
                  onChange={(event) => setRsi({ visible: event.target.checked })}
                />
                <Styles.RowLabel>RSI</Styles.RowLabel>
              </Styles.MenuRow>
              {indicators.rsi.visible && (
                <>
                  <Styles.MenuItem $indented>
                    <Styles.RowLabel>{t('topBar.length')}</Styles.RowLabel>
                    <NumberField
                      label={t('topBar.length')}
                      value={indicators.rsi.length}
                      min={RSI_MIN_LENGTH}
                      max={RSI_MAX_LENGTH}
                      onChange={(length) => setRsi({ length })}
                    />
                  </Styles.MenuItem>
                  <Styles.MenuRow $indented>
                    <input
                      type="checkbox"
                      checked={indicators.rsi.showMa}
                      onChange={(event) => setRsi({ showMa: event.target.checked })}
                    />
                    <Styles.RowLabel>{t('topBar.rsiMa')}</Styles.RowLabel>
                  </Styles.MenuRow>
                </>
              )}
              <Styles.MenuSection>{t('topBar.movingAverages')}</Styles.MenuSection>
              {indicators.sma.map((item, index) => (
                <Styles.SmaBlock key={item.id}>
                <Styles.MenuItem>
                  <Styles.ColorDot
                    type="button"
                    title={t('topBar.sma.style.title')}
                    aria-label={t('topBar.sma.style.label', { number: index + 1 })}
                    aria-expanded={styleOpenId === item.id}
                    $color={item.color}
                    onClick={() => setStyleOpenId((current) => (current === item.id ? null : item.id))}
                  />
                  <Styles.TypeButton
                    type="button"
                    title={t('topBar.sma.type.title')}
                    aria-label={t('topBar.sma.type.label', { number: index + 1 })}
                    onClick={() => setSma(indicators.sma.map((other) => (other.id === item.id ? toggleKind(other) : other)))}
                  >
                    {item.kind === 'ema' ? 'EMA' : 'SMA'}
                  </Styles.TypeButton>
                  <NumberField
                    label={t('topBar.sma.length', { number: index + 1 })}
                    value={item.length}
                    min={SMA_MIN_LENGTH}
                    max={SMA_MAX_LENGTH}
                    onChange={(length) => patchSma(item.id, { length })}
                  />
                  <Styles.SmallButton
                    type="button"
                    title={t('topBar.sma.remove.title')}
                    aria-label={t('topBar.sma.remove.label', { number: index + 1 })}
                    onClick={() => setSma(indicators.sma.filter((other) => other.id !== item.id))}
                  >
                    ×
                  </Styles.SmallButton>
                </Styles.MenuItem>
                {styleOpenId === item.id && (
                  <Styles.StylePanel>
                    <ColorPalette
                      value={item.color}
                      onPick={(color) => patchSma(item.id, { color })}
                      nameOf={(color) => t('topBar.sma.color', { color, number: index + 1 })}
                      otherLabel={t('topBar.sma.otherColor.label', { number: index + 1 })}
                    />
                    <Styles.Widths>
                      {SMA_WIDTHS.map((width) => (
                        <Styles.WidthButton
                          key={width}
                          type="button"
                          aria-label={t('topBar.sma.width', { width, number: index + 1 })}
                          aria-pressed={item.width === width}
                          onClick={() => patchSma(item.id, { width })}
                        >
                          <Styles.WidthSample $width={width} />
                        </Styles.WidthButton>
                      ))}
                    </Styles.Widths>
                  </Styles.StylePanel>
                )}
                </Styles.SmaBlock>
              ))}
              <Styles.AddButton type="button" disabled={indicators.sma.length >= MAX_SMAS} onClick={handleAddSma}>
                {t('topBar.sma.add')}
              </Styles.AddButton>
              <StudiesPanel indicators={indicators} onIndicators={onIndicators} />
            </Styles.Menu>
          )}
        </Styles.MenuAnchor>
        <Styles.MenuAnchor>
          <Styles.Button {...triggerProps('chart', 'dialog')}>
            {t('topBar.chart')}
            <Styles.Caret>
              <CaretIcon />
            </Styles.Caret>
          </Styles.Button>
          {openMenu === 'chart' && (
            <Styles.Menu {...panelProps(t('topBar.chart'))}>
              <ChartMenu chart={chart} onChart={onChart} />
            </Styles.Menu>
          )}
        </Styles.MenuAnchor>
        <Styles.MenuAnchor>
          <Styles.Button {...triggerProps('config', 'dialog')}>
            {t('topBar.settings')}
            <Styles.Caret>
              <CaretIcon />
            </Styles.Caret>
          </Styles.Button>
          {openMenu === 'config' && (
            <Styles.Menu {...panelProps(t('topBar.settings'))}>
              <ConfigPanel onExport={onExportConfig} onImport={onImportConfig} now={configNow} />
              {onShareHoldings && (
                <Styles.MenuRow>
                  <input type="checkbox" checked={shareHoldings} onChange={(event) => onShareHoldings(event.target.checked)} />
                  <Styles.RowLabel>{t('topBar.sharePositions')}</Styles.RowLabel>
                </Styles.MenuRow>
              )}
              <StartAtLogin />
              {onShowShortcuts && (
                <Styles.MenuAction
                  type="button"
                  onClick={() => {
                    setOpenMenu(null)
                    onShowShortcuts()
                  }}
                >
                  {t('topBar.shortcuts')}
                </Styles.MenuAction>
              )}
              <LanguagePanel choice={language} onChoose={onLanguage} />
              <TelegramPanel />
              <BackupPanel />
              <AiPanel />
              <GooglePanel
                {...driveProps}
                hidden={accountHidden}
                onHide={onAccountHidden && (() => onAccountHidden(true))}
                onShow={onAccountHidden && (() => onAccountHidden(false))}
              />
            </Styles.Menu>
          )}
        </Styles.MenuAnchor>
        </Styles.Menus>
        <Styles.Spacer />
        {(notice || words) && (
          <Styles.Notices $words={words !== null} $notice={notice !== null}>
            {notice && (
              <Styles.Warning role="status" title={notice}>
                {notice}
              </Styles.Warning>
            )}
            {words && (
              // A larger thing to press than the account, which is what the keyboard and screen readers have.
              <Styles.StatusWord
                ref={wordRef}
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                title="Google Drive"
                // Nothing hidden from screen readers may hold the focus.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  toggleMenu('account')
                  triggerRefs.account.current?.focus()
                }}
              >
                {words}
              </Styles.StatusWord>
            )}
          </Styles.Notices>
        )}
        {onReplay && (
          <Styles.Button type="button" title={t('topBar.replay')} aria-label={t('topBar.replay')} aria-pressed={replaying} onClick={onReplay}>
            <ReplayIcon />
          </Styles.Button>
        )}
        {alerts && (
          <Styles.MenuAnchor ref={alertsRef}>
            <Styles.Button
              ref={triggerRefs.alerts}
              type="button"
              title={t('topBar.alerts')}
              aria-label={armedAlerts > 0 ? t.plural('topBar.alertsArmed', armedAlerts) : t('topBar.alerts')}
              aria-expanded={openMenu === 'alerts'}
              onClick={() => toggleMenu('alerts')}
            >
              <BellIcon />
              {armedAlerts > 0 && <Styles.Count>{armedAlerts}</Styles.Count>}
            </Styles.Button>
            {openMenu === 'alerts' && (
              <Styles.Menu $right ref={openMenuRef}>
                {alerts}
              </Styles.Menu>
            )}
          </Styles.MenuAnchor>
        )}
        {onOpenCalendar && (
          <Styles.Button type="button" title={t('topBar.calendar')} aria-label={t('topBar.calendar')} onClick={onOpenCalendar}>
            <CalendarIcon />
          </Styles.Button>
        )}
        <Styles.Button type="button" title={t('topBar.saveImage')} aria-label={t('topBar.saveImage')} onClick={onScreenshot}>
          <CameraIcon />
        </Styles.Button>
        <Styles.MenuAnchor ref={themeRef}>
          <Styles.Button {...triggerProps('theme', 'menu')} title={t('topBar.theme')} aria-label={t('topBar.theme')}>
            <PaletteIcon />
            <Styles.Caret>
              <CaretIcon />
            </Styles.Caret>
          </Styles.Button>
          {openMenu === 'theme' && (
            <ChoiceMenu
              right
              panelRef={openMenuRef}
              label={t('topBar.theme')}
              value={theme}
              onPick={pickTheme}
              onClose={() => closeAndReturn('theme')}
              options={THEME_OPTIONS.map((option) => ({
                value: option.name,
                label: t(option.label),
                adornment: (
                  <Styles.ThemeSwatch
                    aria-hidden="true"
                    $chart={themes[option.name].chart.bg}
                    $up={themes[option.name].chart.up}
                    $down={themes[option.name].chart.down}
                    $accent={themes[option.name].ui.accent}
                  />
                ),
              }))}
            />
          )}
        </Styles.MenuAnchor>
        {onToggleList && (
          <Styles.Button
            type="button"
            title={listHidden ? t('topBar.showList.title') : t('topBar.hideList.title')}
            aria-label={listHidden ? t('topBar.showList.label') : t('topBar.hideList.label')}
            aria-pressed={!listHidden}
            onClick={onToggleList}
          >
            <PanelIcon />
          </Styles.Button>
        )}
      </Styles.Main>
      {showsAccount && (
        <Styles.Pin ref={pinRef}>
          <Styles.Divider />
          <Styles.MenuAnchor>
            <AccountControl
              ref={triggerRefs.account}
              look={account}
              email={drive?.status?.email ?? null}
              expanded={openMenu === 'account'}
              onToggle={() => toggleMenu('account')}
            />
            {openMenu === 'account' && (
              <Styles.AccountMenu $right ref={openMenuRef}>
                <GooglePanel {...driveProps} place="account" onNewsShown={noteNews} onHide={onAccountHidden && (() => hideFromMenu(true))} />
              </Styles.AccountMenu>
            )}
          </Styles.MenuAnchor>
        </Styles.Pin>
      )}
    </Styles.Bar>
  )
}
