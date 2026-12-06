import {
  type ComponentProps,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useId,
  useRef,
} from 'react'
import type { LanguageChoice } from '../../../shared/i18n/languages'
import type { AppState, ThemeName } from '../../../shared/types'
import type { ConfigSummary } from '../../domain/configFile'
import { keepTabInside } from '../../domain/dialogFocus'
import { SETTINGS_SECTIONS, type SettingsSection } from '../../domain/settingsSections'
import { useSettingsSection } from '../../hooks/useSettingsSection'
import { useT } from '../../i18n/LanguageContext'
import { SecondaryButton } from '../../styles'
import { AiPanel } from '../TopBar/AiPanel'
import { BackupPanel } from '../TopBar/BackupPanel'
import { ConfigPanel } from '../TopBar/ConfigPanel'
import { GooglePanel } from '../TopBar/GooglePanel'
import { LanguagePanel } from '../TopBar/LanguagePanel'
import { StartAtLogin } from '../TopBar/StartAtLogin'
import { TelegramPanel } from '../TopBar/TelegramPanel'
import * as TopBar from '../TopBar/styles'
import { ThemeChoice } from './ThemeChoice'
import * as Styles from './styles'

type DriveProps = Pick<ComponentProps<typeof GooglePanel>, 'asking' | 'told' | 'saveFirst' | 'news' | 'onSeen' | 'hidden' | 'onHide' | 'onShow'>

type SettingsDialogProps = {
  theme: ThemeName
  onTheme: (theme: ThemeName) => void
  language: LanguageChoice
  onLanguage: (language: LanguageChoice) => void
  onExport: () => void
  onImport: (config: AppState) => void
  configNow: ConfigSummary
  shareHoldings?: boolean
  onShareHoldings?: (on: boolean) => void
  onShowShortcuts?: () => void
  drive: DriveProps
  onClose: () => void
}

const CloseIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
    <path d="M3 3l8 8M11 3l-8 8" />
  </svg>
)

export const SettingsDialog = ({
  theme,
  onTheme,
  language,
  onLanguage,
  onExport,
  onImport,
  configNow,
  shareHoldings = false,
  onShareHoldings,
  onShowShortcuts,
  drive,
  onClose,
}: SettingsDialogProps) => {
  const t = useT()
  const { section, setSection } = useSettingsSection()
  const dialogRef = useRef<HTMLDivElement>(null)
  const tabRefs = useRef<Partial<Record<SettingsSection, HTMLButtonElement | null>>>({})
  const titleId = useId()
  const base = useId()
  const tabId = (one: SettingsSection) => `${base}-tab-${one}`
  const panelId = `${base}-panel`

  useEffect(() => {
    tabRefs.current[section]?.focus()
  }, [])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !dialogRef.current?.contains(document.activeElement)) onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  const goTo = (next: SettingsSection) => {
    setSection(next)
    tabRefs.current[next]?.focus()
  }

  const onTabKeyDown = (event: ReactKeyboardEvent) => {
    const at = SETTINGS_SECTIONS.indexOf(section)
    const last = SETTINGS_SECTIONS.length - 1
    const target =
      event.key === 'ArrowDown' ? (at === last ? 0 : at + 1) : event.key === 'ArrowUp' ? (at === 0 ? last : at - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? last : null
    if (target === null) return
    event.preventDefault()
    goTo(SETTINGS_SECTIONS[target])
  }

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') onClose()
    else keepTabInside(event, dialogRef.current)
    event.stopPropagation()
  }

  const pressedOnBackdrop = useRef(false)
  const onBackdropPress = (event: ReactPointerEvent) => {
    pressedOnBackdrop.current = event.target === event.currentTarget
  }
  const onBackdropClick = (event: ReactMouseEvent) => {
    if (event.target === event.currentTarget && pressedOnBackdrop.current) onClose()
    pressedOnBackdrop.current = false
  }

  return (
    <Styles.Backdrop onPointerDown={onBackdropPress} onClick={onBackdropClick}>
      <Styles.Dialog ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={onKeyDown}>
        <Styles.Header>
          <Styles.Title id={titleId}>{t('topBar.settings')}</Styles.Title>
          <Styles.CloseButton type="button" aria-label={t('settings.close')} title={t('settings.close')} onClick={onClose}>
            <CloseIcon />
          </Styles.CloseButton>
        </Styles.Header>
        <Styles.Body>
          <Styles.Nav role="tablist" aria-orientation="vertical" aria-label={t('settings.sections')}>
            {SETTINGS_SECTIONS.map((one) => (
              <Styles.Tab
                key={one}
                ref={(element) => {
                  tabRefs.current[one] = element
                }}
                type="button"
                role="tab"
                id={tabId(one)}
                aria-selected={one === section}
                aria-controls={panelId}
                tabIndex={one === section ? 0 : -1}
                onClick={() => goTo(one)}
                onKeyDown={onTabKeyDown}
              >
                {t(`settings.section.${one}`)}
              </Styles.Tab>
            ))}
          </Styles.Nav>
          <Styles.Panel role="tabpanel" id={panelId} aria-labelledby={tabId(section)}>
            {section === 'general' && (
              <>
                <LanguagePanel choice={language} onChoose={onLanguage} />
                <ThemeChoice theme={theme} onTheme={onTheme} />
                <Styles.Group>
                  <StartAtLogin />
                  {onShowShortcuts && (
                    <Styles.Actions>
                      <SecondaryButton $compact type="button" onClick={onShowShortcuts}>
                        {t('topBar.shortcuts')}
                      </SecondaryButton>
                    </Styles.Actions>
                  )}
                </Styles.Group>
              </>
            )}
            {section === 'data' && <BackupPanel />}
            {section === 'alerts' && <TelegramPanel />}
            {section === 'accounts' && (
              <>
                <GooglePanel {...drive} place="settings" />
                <AiPanel />
                {onShareHoldings && (
                  <Styles.Group>
                    <TopBar.MenuRow>
                      <input type="checkbox" checked={shareHoldings} onChange={(event) => onShareHoldings(event.target.checked)} />
                      <TopBar.RowLabel>{t('topBar.sharePositions')}</TopBar.RowLabel>
                    </TopBar.MenuRow>
                  </Styles.Group>
                )}
              </>
            )}
            {section === 'config' && <ConfigPanel onExport={onExport} onImport={onImport} now={configNow} />}
          </Styles.Panel>
        </Styles.Body>
      </Styles.Dialog>
    </Styles.Backdrop>
  )
}
