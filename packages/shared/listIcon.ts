const MAX_ICON_UNITS = 16

export type ListIconGroupId = 'markets' | 'sectors' | 'countries' | 'signs' | 'animals'

export const LIST_ICON_GROUPS: { id: ListIconGroupId; icons: string[] }[] = [
  { id: 'markets', icons: ['📈', '📉', '💹', '📊', '💰', '💵', '💶', '💷', '💴', '🪙', '💳', '🏦', '💎', '⚖️', '🧾', '🎯', '🏆', '⭐', '🌟', '🔥', '🚀', '🌙', '☀️', '⚡', '💥', '🛡️', '🔒', '⏳', '🔔', '🧭'] },
  { id: 'sectors', icons: ['💻', '🖥️', '📱', '🤖', '🧠', '🔌', '🔋', '💾', '📡', '🛰️', '🛢️', '⛽', '☢️', '🌞', '🌬️', '💧', '🏭', '🏗️', '⛏️', '🧪', '🏠', '🏢', '🏨', '🛒', '🛍️', '🍔', '🍕', '☕', '🍺', '🍷', '🥤', '🍫', '💊', '💉', '🧬', '🏥', '🚗', '🚚', '✈️', '🚢', '🚆', '📦', '🎮', '🎬', '🎵', '📺', '👟', '👗', '💄', '⌚', '🌾', '🌲', '🚬', '🎰'] },
  { id: 'countries', icons: ['🇺🇸', '🇪🇺', '🇪🇸', '🇬🇧', '🇩🇪', '🇫🇷', '🇮🇹', '🇳🇱', '🇵🇹', '🇨🇭', '🇸🇪', '🇳🇴', '🇩🇰', '🇯🇵', '🇨🇳', '🇭🇰', '🇰🇷', '🇹🇼', '🇮🇳', '🇸🇬', '🇧🇷', '🇲🇽', '🇦🇷', '🇨🇦', '🇦🇺', '🇮🇱'] },
  { id: 'signs', icons: ['🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '🟤', '⚫', '⚪', '🟥', '🟧', '🟨', '🟩', '🟦', '🟪', '⬛', '⬜', '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '✅', '❌', '⚠️', '❓', '❗', '📌', '🔖', '🏷️', '👀', '💡', '🧩', '♻️', '🆕'] },
  { id: 'animals', icons: ['🐂', '🐻', '🦅', '🦁', '🐺', '🦊', '🐢', '🐇', '🦄', '🐋', '🦈', '🐝', '🐉', '🦉', '🐎'] },
]

export const LIST_ICONS = LIST_ICON_GROUPS.flatMap((group) => group.icons)

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

export const toListIcon = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null
  const [first] = segmenter.segment(raw.trim())
  const icon = first?.segment ?? ''
  return icon && icon.length <= MAX_ICON_UNITS && icon.trim() ? icon : null
}
