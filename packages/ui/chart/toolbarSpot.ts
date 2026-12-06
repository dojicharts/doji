import { SPACE } from '../theme/tokens'

export type Box = { left: number; top: number; right: number; bottom: number }

type Size = { width: number; height: number }

type SpotArgs = {
  // The drawing, as the box that holds it, or null when it is out of sight.
  shape: Box | null
  // The part of the chart where the bar may go: without the bar of the time axis.
  area: Size
  toolbar: Size
  // The boxes of the legend, which the bar never covers.
  avoid: Box[]
}

export type Spot = { left: number; top: number; up: boolean }

export const GAP = 12
export const MARGIN = SPACE.sm

const overlaps = (a: Box, b: Box): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

// The part of a drawing that is on the pane, or null when none of it is.
export const clipTo = (box: Box, pane: Box): Box | null => {
  const clipped = {
    left: Math.max(box.left, pane.left),
    top: Math.max(box.top, pane.top),
    right: Math.min(box.right, pane.right),
    bottom: Math.min(box.bottom, pane.bottom),
  }
  return clipped.left <= clipped.right && clipped.top <= clipped.bottom ? clipped : null
}

const boxAt = (left: number, top: number, size: Size): Box => ({ left, top, right: left + size.width, bottom: top + size.height })

// How far down the legend at the top reaches: the bottom of the rows that follow one another from the first, with their buttons.
const CHAINED = SPACE.sm

const legendBottom = (rows: Box[]): number => {
  const ordered = [...rows].sort((a, b) => a.top - b.top)
  if (ordered.length === 0) return 0
  return ordered.slice(1).reduce((bottom, row) => (row.top <= bottom + CHAINED ? Math.max(bottom, row.bottom) : bottom), ordered[0].bottom)
}

// Where the bar of the selected line goes: just above the drawing, or beside the legend if that is in the way, or
// under the drawing, and under the legend when there is no other room. Its panels open upwards from the lower half.
export const toolbarSpot = ({ shape, area, toolbar, avoid }: SpotArgs): Spot => {
  const widest = Math.max(MARGIN, area.width - toolbar.width - MARGIN)
  const clamp = (left: number) => Math.min(widest, Math.max(MARGIN, left))
  const free = (box: Box) => !avoid.some((other) => overlaps(box, other))
  const fits = (box: Box) => box.top >= MARGIN && box.bottom <= area.height - MARGIN && box.left >= MARGIN && box.right <= area.width - MARGIN
  const spot = (left: number, top: number): Spot => ({ left, top, up: top + toolbar.height / 2 > area.height / 2 })

  const beneathTop = Math.max(MARGIN, legendBottom(avoid) + MARGIN)
  const visible = shape !== null && clipTo(shape, { left: 0, top: 0, right: area.width, bottom: area.height }) !== null
  // Under the legend, in the first place that is clear of its rows and of the drawing: centred, or by either side of the drawing.
  const beneathLegend = (): Spot => {
    const centred = clamp((area.width - toolbar.width) / 2)
    const lefts = visible && shape ? [centred, shape.right + GAP, shape.left - GAP - toolbar.width, MARGIN] : [centred]
    const found = lefts.map(clamp).find((left) => {
      const box = boxAt(left, beneathTop, toolbar)
      return free(box) && !(visible && shape && overlaps(box, shape))
    })
    return spot(found ?? centred, beneathTop)
  }
  if (!visible || !shape) return beneathLegend()

  const left = clamp((shape.left + shape.right) / 2 - toolbar.width / 2)
  const above = shape.top - GAP - toolbar.height
  const there = boxAt(left, above, toolbar)
  if (fits(there)) {
    if (free(there)) return spot(left, above)
    const beside = Math.max(...avoid.filter((other) => overlaps(there, other)).map((other) => other.right)) + GAP
    const next = boxAt(beside, above, toolbar)
    if (fits(next) && free(next)) return spot(beside, above)
  }
  const below = shape.bottom + GAP
  const under = boxAt(left, below, toolbar)
  if (fits(under) && free(under)) return spot(left, below)
  return beneathLegend()
}
