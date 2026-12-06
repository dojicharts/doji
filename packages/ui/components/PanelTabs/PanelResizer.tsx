import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react'
import { clampPanelHeight, PANEL_KEY_STEP, PANEL_MIN_HEIGHT } from '../../domain/panelTabs'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type PanelResizerProps = {
  height: number | undefined
  measure: () => number
  onResize: (height: number) => void
}

type Grip = { y: number; height: number; max: number }

const maxHeight = (): number => Math.round(window.innerHeight * 0.6)

export const PanelResizer = ({ height, measure, onResize }: PanelResizerProps) => {
  const t = useT()
  const [grip, setGrip] = useState<Grip | null>(null)
  const latest = useRef(onResize)

  useEffect(() => {
    latest.current = onResize
  })

  useEffect(() => {
    if (!grip) return undefined
    const handleMove = (event: PointerEvent) => latest.current(clampPanelHeight(grip.height + grip.y - event.clientY, grip.max))
    const handleEnd = () => setGrip(null)
    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleEnd)
    window.addEventListener('pointercancel', handleEnd)
    return () => {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleEnd)
      window.removeEventListener('pointercancel', handleEnd)
    }
  }, [grip])

  const handleDown = (event: ReactPointerEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    setGrip({ y: event.clientY, height: height ?? measure(), max: maxHeight() })
  }

  const handleKey = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowUp' ? PANEL_KEY_STEP : event.key === 'ArrowDown' ? -PANEL_KEY_STEP : 0
    if (step === 0) return
    event.preventDefault()
    onResize(clampPanelHeight((height ?? measure()) + step, maxHeight()))
  }

  return (
    <>
      <Styles.Handle
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label={t('panels.heightLabel')}
        aria-valuemin={PANEL_MIN_HEIGHT}
        aria-valuemax={maxHeight()}
        aria-valuenow={height === undefined ? undefined : clampPanelHeight(height, maxHeight())}
        title={t('panels.heightHint')}
        $active={grip !== null}
        onPointerDown={handleDown}
        onKeyDown={handleKey}
      />
      {grip && <Styles.Shield />}
    </>
  )
}
