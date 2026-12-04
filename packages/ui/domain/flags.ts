import { isSection } from '../../shared/listItems'
import type { Translate } from '../../shared/i18n/translate'
import type { FlagColor, ListItem, ListSection } from '../../shared/types'

export const flagName = (color: FlagColor, t: Translate): string => t(`flags.${color}`)

export const flagTitle = (color: FlagColor, t: Translate): string => t(`flags.named.${color}`)

export const onlyFlagged = (items: ListItem[], flags: Record<string, FlagColor>): ListItem[] => {
  const kept: ListItem[] = []
  let section: ListSection | null = null
  items.forEach((item) => {
    if (isSection(item)) {
      section = item
      return
    }
    if (!flags[item.symbol]) return
    if (section) kept.push(section)
    section = null
    kept.push(item)
  })
  return kept
}
