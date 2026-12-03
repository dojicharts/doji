type Closing = { leave: () => void; settled: () => Promise<void>; done: () => unknown }

// What to do when the app asks the page to close: leave the page, so that it saves, wait for the saves and say so.
export const closeWhenSaved = ({ leave, settled, done }: Closing): (() => Promise<void>) => {
  let closing = false
  return async () => {
    if (closing) return
    closing = true
    try {
      leave()
      await settled()
    } finally {
      await done()
    }
  }
}
