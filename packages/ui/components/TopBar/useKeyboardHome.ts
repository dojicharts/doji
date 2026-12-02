import { useCallback, useLayoutEffect, useRef } from 'react'

export const useKeyboardHome = (view: unknown) => {
  const part = useRef<HTMLDivElement>(null)
  const home = useRef<HTMLElement | null>(null)
  const hadKeyboard = useRef(false)

  const note = useCallback(() => {
    hadKeyboard.current = part.current?.contains(document.activeElement) ?? false
  }, [])

  useLayoutEffect(() => {
    if (hadKeyboard.current && !part.current?.contains(document.activeElement)) home.current?.focus()
    hadKeyboard.current = false
  }, [view])

  const asHome = useCallback((element: HTMLElement | null) => {
    home.current = element
  }, [])

  return { part, asHome, note }
}
