export const withTimeout =
  <Init extends object, Result>(fetchImpl: (url: string, init: Init & { signal: AbortSignal }) => Promise<Result>, ms: number) =>
  (url: string, init?: Init): Promise<Result> =>
    fetchImpl(url, { ...(init as Init), signal: AbortSignal.timeout(ms) })
