import styled from 'styled-components'
import { withAlpha } from '../theme/alpha'
import { RADIUS, SPACE, font } from '../theme/tokens'

export const RANGE_BAR_HEIGHT = 28

export const Wrapper = styled.div`
  position: absolute;
  inset: 0;
`

export const Canvas = styled.div`
  position: absolute;
  inset: 0 0 ${RANGE_BAR_HEIGHT}px 0;

  &[data-cursor='pointer'] * {
    cursor: pointer !important;
  }

  &[data-cursor='grabbing'] * {
    cursor: grabbing !important;
  }

  &[data-cursor='crosshair'] * {
    cursor: crosshair !important;
  }
`

// The box of a legend holds the rows and lets the pointer through. Each row lies on a translucent layer of the colour of
// the chart, so that the candles under the words do not strike through them while the rest of the chart stays in sight.
export const Legend = styled.div<{ $top: number; $raised?: boolean }>`
  position: absolute;
  top: ${(props) => props.$top}px;
  left: ${SPACE.md - SPACE.sm}px;
  width: fit-content;
  max-width: calc(100% - 190px + ${2 * SPACE.sm}px);
  z-index: ${(props) => (props.$raised ? 5 : 3)};
  display: flex;
  flex-direction: column;
  gap: ${SPACE.half}px;
  pointer-events: none;
  ${font('body')}
  line-height: 20px;
  color: ${(props) => props.theme.ui.text};
`

export const LegendRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${SPACE.xs}px ${SPACE.sm}px;
  width: fit-content;
  max-width: 100%;
  padding: 0 ${SPACE.sm}px;
  border-radius: ${RADIUS.md}px;
  background: ${(props) => withAlpha(props.theme.chart.bg, 0.85)};
`

export const LegendTitle = styled.div`
  ${font('label')}
`

export const LegendEarnings = styled.span`
  padding: ${SPACE.half}px ${SPACE.xs}px;
  ${font('caption')}
  color: ${(props) => props.theme.ui.accent};
  border: 1px solid ${(props) => props.theme.ui.accent};
  border-radius: ${RADIUS.md}px;
  white-space: nowrap;
`

export const LegendLabel = styled.div`
  flex-shrink: 0;
  color: ${(props) => props.theme.ui.textMuted};
  white-space: nowrap;
`

export const LegendValue = styled.div<{ $color: string }>`
  color: ${(props) => props.$color};
  font-variant-numeric: tabular-nums;
`

export const LegendPair = styled.div`
  display: flex;
  gap: ${SPACE.xs}px;
  white-space: nowrap;
`

export const LegendValues = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 ${SPACE.sm}px;
  min-width: 0;
`

// The row of an indicator: its name and its values. What can be done with it stands out of the row, after its end.
export const LegendItem = styled(LegendRow)<{ $hidden?: boolean }>`
  position: relative;
  flex-wrap: nowrap;
  align-items: flex-start;
  pointer-events: auto;

  & > ${LegendLabel}, & > ${LegendValues} {
    opacity: ${(props) => (props.$hidden ? 0.5 : 1)};
  }
`

export const LegendActions = styled.div<{ $hidden?: boolean }>`
  position: absolute;
  top: 0;
  left: 100%;
  display: flex;
  gap: ${SPACE.half}px;
  padding-left: ${SPACE.xs}px;
  border-radius: ${RADIUS.md}px;
  background: ${(props) => withAlpha(props.theme.chart.bg, 0.85)};
  background-clip: content-box;
  opacity: ${(props) => (props.$hidden ? 1 : 0)};
  pointer-events: ${(props) => (props.$hidden ? 'auto' : 'none')};
  transition: opacity 120ms;

  ${LegendItem}:hover &,
  ${LegendItem}:has(:focus-visible) & {
    opacity: 1;
    pointer-events: auto;
  }

  @media (hover: none) {
    opacity: 1;
    pointer-events: auto;
  }
`

export const LegendAction = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: ${RADIUS.sm}px;
  color: ${(props) => props.theme.ui.textMuted};

  &:hover {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.text};
  }

  &:focus-visible {
    outline: 2px solid ${(props) => props.theme.ui.accent};
  }
`

export const LegendPopover = styled.div<{ $up?: boolean }>`
  position: absolute;
  ${(props) => (props.$up ? `bottom: calc(100% + ${SPACE.xs}px);` : `top: calc(100% + ${SPACE.xs}px);`)}
  left: 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: ${SPACE.xs}px;
  width: 264px;
  max-width: calc(100vw - ${SPACE.lg}px);
  padding: ${SPACE.sm}px ${SPACE.xs}px;
  background: ${(props) => props.theme.ui.popup};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.md}px;
  box-shadow: 0 2px 8px ${(props) => props.theme.ui.shadow};
  pointer-events: auto;
`

export const LegendPopoverBody = styled.div`
  display: contents;
`

export const LegendPopoverHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 ${SPACE.xs}px 0 ${SPACE.sm}px;
  ${font('label')}
  font-weight: 600;
`

export const Notice = styled.div`
  position: absolute;
  top: 8px;
  right: 72px;
  z-index: 3;
  padding: ${SPACE.xs}px ${SPACE.sm}px;
  border-radius: ${RADIUS.sm}px;
  background: ${(props) => props.theme.ui.popup};
  border: 1px solid ${(props) => props.theme.ui.border};
  color: ${(props) => props.theme.ui.textMuted};
`

export const AutoFit = styled.button`
  position: absolute;
  right: 6px;
  bottom: ${RANGE_BAR_HEIGHT + 3}px;
  z-index: 3;
  height: 20px;
  padding: 0 ${SPACE.xs}px;
  border-radius: ${RADIUS.sm}px;
  background: ${(props) => props.theme.ui.popup};
  border: 1px solid ${(props) => props.theme.ui.accent};
  color: ${(props) => props.theme.ui.accent};
  ${font('caption')}
  line-height: 18px;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }
`

// Where it goes is set by the chart, from where the drawing is: it is never in the way of the legend.
export const Toolbar = styled.div`
  position: absolute;
  z-index: 4;
  display: flex;
  align-items: center;
  gap: ${SPACE.xs}px;
  height: 38px;
  padding: 0 ${SPACE.sm}px;
  background: ${(props) => props.theme.ui.popup};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.md}px;
  box-shadow: 0 2px 8px ${(props) => props.theme.ui.shadow};
`

export const ToolbarDivider = styled.div`
  width: 1px;
  height: 20px;
  margin: 0 ${SPACE.xs}px;
  background: ${(props) => props.theme.ui.border};
`

export const ColorButton = styled.button<{ $color: string }>`
  width: 18px;
  height: 18px;
  margin: 0 ${SPACE.xs}px;
  border-radius: 50%;
  background: ${(props) => props.$color};
  box-shadow: inset 0 0 0 1px ${(props) => props.theme.ui.border};

  &[aria-expanded='true'] {
    box-shadow:
      0 0 0 2px ${(props) => props.theme.ui.popup},
      0 0 0 4px ${(props) => props.theme.ui.accent};
  }
`

export const OpacitySlider = styled.input`
  width: 72px;
  accent-color: ${(props) => props.theme.ui.accent};
  cursor: pointer;
`

export const StyleAnchor = styled.div`
  position: relative;
`

export const StylePanel = styled.div<{ $start?: boolean; $up?: boolean }>`
  position: absolute;
  ${(props) => (props.$up ? 'bottom' : 'top')}: calc(100% + 8px);
  left: ${(props) => (props.$start ? '0' : '50%')};
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: ${SPACE.xs}px;
  padding: ${SPACE.sm}px;
  transform: ${(props) => (props.$start ? 'none' : 'translateX(-50%)')};
  background: ${(props) => props.theme.ui.popup};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.md}px;
  box-shadow: 0 2px 8px ${(props) => props.theme.ui.shadow};
`

export const StyleRow = styled.div`
  display: flex;
  align-items: center;
  gap: ${SPACE.xs}px;
`

export const LineText = styled.input<{ $narrow?: boolean }>`
  width: ${(props) => (props.$narrow ? 72 : 110)}px;
  height: 26px;
  padding: 0 ${SPACE.sm}px;
  ${font('small')}
  color: ${(props) => props.theme.ui.text};
  background: ${(props) => props.theme.ui.panel};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.sm}px;

  &:focus {
    outline: none;
    border-color: ${(props) => props.theme.ui.accent};
  }
`

export const OpacityValue = styled.span`
  min-width: 32px;
  ${font('caption')}
  font-variant-numeric: tabular-nums;
  color: ${(props) => props.theme.ui.textMuted};
`

export const ToolbarButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: ${RADIUS.sm}px;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }

  &[aria-pressed='true'] {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.accent};
  }
`

export const WidthSample = styled.div<{ $width: number }>`
  width: 16px;
  height: ${(props) => props.$width}px;
  border-radius: 2px;
  background: currentColor;
`


export const RangeBar = styled.div`
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  gap: ${SPACE.half}px;
  height: ${RANGE_BAR_HEIGHT}px;
  padding: 0 ${SPACE.sm}px;
  border-top: 1px solid ${(props) => props.theme.ui.separator};
  ${font('small')}
`

export const RangeSpans = styled.div`
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  align-content: flex-start;
  align-items: center;
  gap: ${SPACE.half}px;
  min-width: 0;
  height: 22px;
  overflow: hidden;
`

export const RangeButton = styled.button`
  flex: none;
  height: 22px;
  padding: 0 ${SPACE.sm}px;
  border-radius: ${RADIUS.sm}px;
  color: ${(props) => props.theme.ui.textMuted};

  &:hover {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.text};
  }

  &[aria-pressed='true'] {
    background: ${(props) => props.theme.ui.active};
    color: ${(props) => props.theme.ui.accent};
  }
`

export const ScaleToggles = styled.div`
  display: flex;
  flex: none;
  gap: ${SPACE.half}px;
  margin-left: auto;
`

export const RangeDivider = styled.div`
  flex: none;
  width: 1px;
  height: 16px;
  margin: 0 ${SPACE.xs}px;
  background: ${(props) => props.theme.ui.separator};
`

export const GoTo = styled.form`
  display: flex;
  flex: none;
`

export const GoToField = styled.input`
  height: 22px;
  padding: 0 ${SPACE.xs}px;
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.sm}px;
  background: transparent;
  color: ${(props) => props.theme.ui.textMuted};
  font: inherit;
  color-scheme: ${(props) => props.theme.ui.scheme};
`

export const AlertRepeat = styled.select`
  height: 26px;
  padding: 0 ${SPACE.xs}px;
  ${font('small')}
  color: ${(props) => props.theme.ui.text};
  background: ${(props) => props.theme.ui.panel};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.sm}px;
`

export const AlertUntil = styled.input`
  width: 122px;
  height: 26px;
  padding: 0 ${SPACE.xs}px;
  font: inherit;
  ${font('small')}
  color: ${(props) => props.theme.ui.text};
  background: ${(props) => props.theme.ui.panel};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.sm}px;
  color-scheme: ${(props) => props.theme.ui.scheme};
`
