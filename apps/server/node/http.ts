import { withTimeout } from '../../../packages/core/net'
import type { Http, HttpRequest } from '../../../packages/core/ports'

type Init = HttpRequest & { signal: AbortSignal }

export const createNodeHttp = (ms: number): Http => withTimeout((url: string, init: Init) => fetch(url, init), ms)
