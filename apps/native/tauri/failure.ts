export type Invoke = <Result>(command: string, args?: Record<string, unknown>) => Promise<Result>

type Failure = { kind: 'missing' | 'refused' | 'failed'; message: string }

const isFailure = (error: unknown): error is Failure =>
  typeof error === 'object' && error !== null && 'kind' in error && 'message' in error && typeof error.message === 'string'

export const isMissing = (error: unknown): boolean => isFailure(error) && error.kind === 'missing'

// Rust rejects with plain data, and core expects its failures to be Errors.
export const asError = (error: unknown): Error => {
  if (error instanceof Error) return error
  if (isFailure(error)) return Object.assign(new Error(error.message), { kind: error.kind })
  return new Error(String(error))
}

export const orFail = async <Result>(work: Promise<Result>): Promise<Result> => {
  try {
    return await work
  } catch (error) {
    throw asError(error)
  }
}
