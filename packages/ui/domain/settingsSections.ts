export const SETTINGS_SECTIONS = ['general', 'data', 'alerts', 'accounts', 'config'] as const

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

export const readSection = (text: string | null): SettingsSection =>
  SETTINGS_SECTIONS.find((section) => section === text) ?? 'general'
