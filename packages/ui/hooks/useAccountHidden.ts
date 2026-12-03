import { useCallback, useEffect, useState } from 'react'

// Kept in this browser and not in state.json: a new saved field needs a new STATE_FORMAT, which other computers would
// tell as another version of doji.
const KEY = 'doji.accountHidden'

type Kept = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

// Null where the browser keeps nothing.
const read = (storage?: Kept): boolean | null => {
  try {
    return (storage ?? window.localStorage).getItem(KEY) === '1'
  } catch {
    return null
  }
}

// Whether the account control of the top bar is hidden here.
export const useAccountHidden = (storage?: Kept) => {
  const [hidden, setHere] = useState(() => read(storage) ?? false)

  const setHidden = useCallback(
    (on: boolean) => {
      setHere(on)
      try {
        const kept = storage ?? window.localStorage
        if (on) kept.setItem(KEY, '1')
        else kept.removeItem(KEY)
      } catch {
        // It then lasts as long as this tab.
      }
    },
    [storage],
  )

  // The tabs of a doji follow each other.
  useEffect(() => {
    const follow = (event: StorageEvent) => {
      if (event.key !== KEY && event.key !== null) return
      const now = read(storage)
      if (now !== null) setHere(now)
    }
    window.addEventListener('storage', follow)
    return () => window.removeEventListener('storage', follow)
  }, [storage])

  return { hidden, setHidden }
}
