// doji over HTTP, as the server of this repository serves it.
import { type Connection, type DojiClient, createDojiClient } from './client'
import { readAlerts } from './messages'
import { createLiveStream } from './tickStream'

// A browser gives up on a request that outlives its page with a bigger body, some 64 KiB.
const KEEPALIVE_SAFE_BYTES = 60_000

const send: Connection['send'] = async ({ method, path, body, keepalive }) => {
  const response = await fetch(path, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body }),
    ...(keepalive === undefined ? {} : { keepalive }),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

export const createHttpClient = (): DojiClient => {
  // One connection for all the prices and alerts a client is asked for.
  const stream = createLiveStream()
  return createDojiClient({
    send,
    leavingBytes: KEEPALIVE_SAFE_BYTES,
    logo: { at: (symbol) => `/api/logo?symbol=${encodeURIComponent(symbol)}` },
    openTicks: stream.openTicks,
    openAlerts: (onAlerts) =>
      stream.openAlerts((data) => {
        const alerts = readAlerts(data)
        if (alerts) onAlerts(alerts)
      }),
  })
}
