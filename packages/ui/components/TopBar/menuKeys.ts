import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'

const isRadio = (element: Element): element is HTMLInputElement => element instanceof HTMLInputElement && element.type === 'radio'

const groupOf = (panel: HTMLElement, radio: HTMLInputElement): HTMLInputElement[] =>
  radio.name
    ? [...panel.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter((other) => other.name === radio.name && other.form === radio.form)
    : [radio]

const stopOfRadio = (panel: HTMLElement, radio: HTMLInputElement): HTMLInputElement => {
  const group = groupOf(panel, radio)
  return group.find((other) => other.checked) ?? group[0]
}

export const stopsOf = (panel: HTMLElement): HTMLElement[] => {
  const stops: HTMLElement[] = []
  panel.querySelectorAll<HTMLElement>(FOCUSABLE).forEach((element) => {
    if (element.matches('[tabindex="-1"], input[type="file"]') || element.closest('[aria-hidden="true"], [hidden]')) return
    const stop = isRadio(element) ? stopOfRadio(panel, element) : element
    if (!stops.includes(stop)) stops.push(stop)
  })
  return stops
}

const WITHOUT_OWN_KEYS = ['checkbox', 'radio', 'color', 'button', 'submit']
const TEXT_FIELDS = ['text', 'password', 'search']

const keepsItsKey = (target: HTMLElement, key: string): boolean => {
  if (target.matches('select, textarea')) return true
  if (!(target instanceof HTMLInputElement) || WITHOUT_OWN_KEYS.includes(target.type)) return false
  return !TEXT_FIELDS.includes(target.type) || key === 'Home' || key === 'End'
}

export const moveInMenu = (event: ReactKeyboardEvent, panel: HTMLElement): void => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const target = event.target as HTMLElement
  if (keepsItsKey(target, event.key)) return
  const stops = stopsOf(panel)
  if (stops.length === 0) return
  const here = isRadio(target) ? stopOfRadio(panel, target) : target
  const at = stops.indexOf(here)
  const next: Record<string, number> = {
    ArrowDown: at + 1,
    ArrowUp: at === -1 ? stops.length - 1 : at - 1,
    Home: 0,
    End: stops.length - 1,
  }
  const index = next[event.key]
  if (index === undefined) return
  event.preventDefault()
  stops[(index + stops.length) % stops.length].focus()
}
