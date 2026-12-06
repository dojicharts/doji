import { useCallback, useState } from 'react'
import { type SettingsSection, readSection } from '../domain/settingsSections'

const KEY = 'doji.settingsSection'

type Kept = Pick<Storage, 'getItem' | 'setItem'>

const load = (storage?: Kept): SettingsSection => {
  try {
    return readSection((storage ?? window.localStorage).getItem(KEY))
  } catch {
    return 'general'
  }
}

export const useSettingsSection = (storage?: Kept) => {
  const [section, setHere] = useState(() => load(storage))

  const setSection = useCallback(
    (next: SettingsSection) => {
      setHere(next)
      try {
        ;(storage ?? window.localStorage).setItem(KEY, next)
      } catch {
      }
    },
    [storage],
  )

  return { section, setSection }
}
