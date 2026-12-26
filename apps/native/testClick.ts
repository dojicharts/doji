const POLL_MS = 100

const find = (name: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('button, a')].find((button) => button.getAttribute('aria-label') === name || button.textContent?.trim() === name)

export const pressButton = (name: string, limitMs = 3000): Promise<boolean> =>
  new Promise((done) => {
    const started = Date.now()
    const look = (): void => {
      const button = find(name)
      if (button) {
        button.click()
        done(true)
        return
      }
      if (Date.now() - started >= limitMs) {
        done(false)
        return
      }
      setTimeout(look, POLL_MS)
    }
    look()
  })
