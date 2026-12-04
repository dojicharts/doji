import en from './en.json' with { type: 'json' }
import es from './es.json' with { type: 'json' }
import { type Language, localeOf } from './languages'

export type MessageKey = keyof typeof en

type Base<Key extends string> = Key extends `${infer Name}.other` ? Name : never

export type PluralKey = Base<MessageKey>

export type Values = Record<string, string | number>

export type Translate = {
  (key: MessageKey, values?: Values): string
  plural: (key: PluralKey, count: number, values?: Values) => string
  language: Language
}

const MESSAGES: Record<Language, Record<MessageKey, string>> = { en, es }

const fill = (text: string, values: Values | undefined): string =>
  values ? text.replace(/\{(\w+)\}/g, (hole, name: string) => (name in values ? String(values[name]) : hole)) : text

const made = new Map<Language, Translate>()

export const translator = (language: Language): Translate => {
  const known = made.get(language)
  if (known) return known
  const messages = MESSAGES[language]
  const rules = new Intl.PluralRules(localeOf(language))
  const translate = ((key: MessageKey, values?: Values) => fill(messages[key], values)) as Translate
  translate.plural = (key, count, values) => {
    const form = rules.select(count) === 'one' ? 'one' : 'other'
    return fill(messages[`${key}.${form}` as MessageKey], { count, ...values })
  }
  translate.language = language
  made.set(language, translate)
  return translate
}
