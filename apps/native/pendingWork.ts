export type PendingWork = {
  track: <Result>(work: Promise<Result>) => Promise<Result>
  // Resolves once nothing is running, whatever became of the work, and so also for work that began while it waited.
  settled: () => Promise<void>
}

export const createPendingWork = (): PendingWork => {
  const running = new Set<Promise<unknown>>()
  return {
    track: (work) => {
      running.add(work)
      const done = (): void => void running.delete(work)
      work.then(done, done)
      return work
    },
    settled: async () => {
      while (running.size > 0) await Promise.allSettled([...running])
    },
  }
}
