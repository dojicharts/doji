// What the logic needs from the platform it runs on. apps/server/node/ gives each one for Node.
import type { DailyCloses } from './alertMonitor'
import type { AlertPlan, FiredElsewhere } from './alertPlan'

// Names are relative to the folder doji keeps its files in, with "/" between folders. In an app, that folder is the one
// appDataFolder.ts gives.
export type Files = {
  // Null when there is no such file, as for readBytes.
  readText: (name: string) => Promise<string | null>
  readBytes: (name: string) => Promise<Uint8Array | null>
  // Makes the folders it needs. Whoever reads sees the old content or the new, never half of it. A flushed write is on
  // disk before it takes the old one's place.
  write: (name: string, content: string | Uint8Array, how: { flushed: boolean }) => Promise<void>
  // Byte for byte.
  copy: (from: string, to: string) => Promise<void>
  // A file that is missing is removed already.
  remove: (name: string) => Promise<void>
  // The names in a folder, "" for the top one. None when there is no such folder.
  list: (folder: string) => Promise<string[]>
  // When the file was last written, in milliseconds. Null when there is none.
  changedAt: (name: string) => Promise<number | null>
}

export type SecretName = 'telegram' | 'backup' | 'google'

export type SecretRecord = {
  // Rejects when there is none or it cannot be read: an unreadable record must not pass for a sign-out. When there is
  // none, with a missingSecret(), and when it is not JSON, with a SyntaxError.
  load: () => Promise<unknown>
  save: (value: unknown) => Promise<void>
  // A record that is missing is cleared already.
  clear: () => Promise<void>
}

// Keys and sessions, each kept apart from the settings and from the other files.
export type Secrets = (name: SecretName) => SecretRecord

// The parts of an upload to Drive go as bytes, so a cut never falls inside a character.
export type HttpRequest = { method?: string; headers?: Record<string, string>; body?: string | Uint8Array<ArrayBuffer> }

export type HttpAnswer = {
  status: number
  headers: { get: (name: string) => string | null }
  json: () => Promise<unknown>
  text: () => Promise<string>
  arrayBuffer: () => Promise<ArrayBuffer>
}

// Rejects when no answer comes, and gives up on one that takes too long.
export type Http = (url: string, request?: HttpRequest) => Promise<HttpAnswer>

export type SocketEvent = { data?: unknown }

export type SocketLike = {
  send: (data: string) => void
  close: () => void
  addEventListener: (type: 'open' | 'message' | 'close' | 'error', listener: (event: SocketEvent) => void) => void
}

export type OpenSocket = (url: string) => SocketLike

export type Clock = {
  // Milliseconds since 1970.
  now: () => number
  setTimer: (run: () => void, ms: number) => unknown
  clearTimer: (timer: unknown) => void
  // Runs again and again until the returned function is called.
  every: (run: () => void, ms: number) => () => void
}

// What Yahoo asks for before it answers about a company: a word, and the cookie it goes with. `headers` carry that
// cookie, and are empty where the platform keeps and sends cookies by itself.
export type YahooSession = { crumb: string; headers: Record<string, string> }

export type OpenYahooSession = () => Promise<YahooSession>

export type AlertWatch = {
  plan: (plan: AlertPlan) => Promise<void>
  closes: (symbol: string, daily: DailyCloses | null) => Promise<void>
  pending: () => Promise<FiredElsewhere[]>
  recorded: (ids: string[], plan: AlertPlan) => Promise<void>
  onFired: (listener: (fired: FiredElsewhere[]) => void) => () => void
}

export type GoogleReturn = {
  open: () => Promise<string>
  close: () => void
}

// Everything doji needs from a platform.
export type Ports = {
  http: Http
  openSocket: OpenSocket
  files: Files
  secrets: Secrets
  clock: Clock
  openYahooSession: OpenYahooSession
  alertWatch?: AlertWatch
  googleReturn?: GoogleReturn
}
