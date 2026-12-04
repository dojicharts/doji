import type { MessageKey, Translate, Values } from '../../shared/i18n/translate'

export type Message = { key: MessageKey; values?: Values }

export const said = (t: Translate, message: Message | null): string | null => (message ? t(message.key, message.values) : null)
