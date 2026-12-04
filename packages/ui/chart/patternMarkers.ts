import type { SeriesMarker, Time } from 'lightweight-charts'
import type { Translate } from '../../shared/i18n/translate'
import type { Bar, PatternKind } from '../../shared/types'
import type { FoundPattern } from '../domain/patterns'

type Colors = { up: string; down: string; neutral: string }

const LOOKS: Record<PatternKind, { text: 'hammer' | 'engulfing' | 'star' | 'doji'; side: 'up' | 'down' | 'neutral' }> = {
  hammer: { text: 'hammer', side: 'up' },
  bullishEngulfing: { text: 'engulfing', side: 'up' },
  shootingStar: { text: 'star', side: 'down' },
  bearishEngulfing: { text: 'engulfing', side: 'down' },
  doji: { text: 'doji', side: 'neutral' },
}

const NEUTRAL_SIZE = 0.6

export const patternMarkers = (found: FoundPattern[], bars: Pick<Bar, 'time'>[], colors: Colors, t: Translate): SeriesMarker<Time>[] =>
  found.flatMap(({ index, kind }): SeriesMarker<Time>[] => {
    const bar = bars[index]
    if (!bar) return []
    const look = LOOKS[kind]
    if (look.side === 'neutral') {
      return [{ time: bar.time as Time, position: 'aboveBar', shape: 'circle', color: colors.neutral, text: t(`chart.patterns.${look.text}`), size: NEUTRAL_SIZE }]
    }
    const up = look.side === 'up'
    return [
      {
        time: bar.time as Time,
        position: up ? 'belowBar' : 'aboveBar',
        shape: up ? 'arrowUp' : 'arrowDown',
        color: up ? colors.up : colors.down,
        text: t(`chart.patterns.${look.text}`),
        size: 1,
      },
    ]
  })
