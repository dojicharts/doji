// doji in the same process as the interface, as an app without a server runs it. It answers what the server would:
// what it asks goes to the same API, and what comes back is a copy, as if it had crossed the network.
import type { Doji } from '../../core/createDoji'
import type { Logo } from '../../core/logoStore'
import { SYMBOL_PATTERN } from '../../shared/symbols'
import { type Connection, type DesktopApi, type DojiClient, createDojiClient } from './client'
import { MAX_READER_SYMBOLS, readAlerts, readTicks } from './messages'

type OwnDoji = Pick<Doji, 'api' | 'hub' | 'alerts'>

// Through JSON text, so that the interface never shares an object with what doji keeps.
const copied = (value: unknown): unknown => {
  const text: string | undefined = JSON.stringify(value)
  return text === undefined ? null : JSON.parse(text)
}

// A data address needs no revoking, and the page may still read the pixels of what it shows from it.
const addressOf = ({ bytes, contentType }: Logo): string =>
  `data:${contentType};base64,${btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))}`

// What doji tells, passed on later: it drops a listener that fails while it tells, as no server's reader is dropped.
// A listener that has closed hears no more.
const passedOn = <Message>(
  join: (hear: (message: Message) => void) => () => void,
  deliver: (data: string) => void,
): (() => void) => {
  let open = true
  const leave = join((message) => {
    const data = JSON.stringify(message)
    queueMicrotask(() => {
      if (open) deliver(data)
    })
  })
  return () => {
    open = false
    leave()
  }
}

export const createInProcessClient = (doji: OwnDoji, desktop?: DesktopApi): DojiClient => {
  const ask = (method: string, target: string, body: unknown) => {
    const url = new URL(target, 'http://doji')
    return doji.api({ method, path: url.pathname, query: url.searchParams, body })
  }

  const send: Connection['send'] = async ({ method, path, body }) => {
    const result = await ask(method, path, body === undefined ? null : JSON.parse(body))
    // Logos are asked for apart: an image is no answer here.
    if ('image' in result) return { status: 404, body: { error: 'not_found' } }
    return { status: result.status, body: copied(result.body) }
  }

  const loadLogo = async (symbol: string): Promise<string | null> => {
    const result = await ask('GET', `/api/logo?symbol=${encodeURIComponent(symbol)}`, null)
    return 'image' in result ? addressOf(result.image) : null
  }

  // As the server reads the symbols of a stream.
  const openTicks: Connection['openTicks'] = (symbols, onTicks) => {
    const readable = symbols.slice(0, MAX_READER_SYMBOLS).filter((symbol) => SYMBOL_PATTERN.test(symbol))
    const wanted = [...new Set(readable.map((symbol) => symbol.toUpperCase()))]
    if (wanted.length === 0) return () => undefined
    return passedOn(
      (hear) => doji.hub.join(wanted, hear),
      (data) => {
        const ticks = readTicks(data)
        if (ticks.length > 0) onTicks(ticks)
      },
    )
  }

  const openAlerts: Connection['openAlerts'] = (onAlerts) =>
    passedOn(
      (hear) => doji.alerts.subscribe(hear),
      (data) => {
        const alerts = readAlerts(data)
        if (alerts) onAlerts(alerts)
      },
    )

  const client = createDojiClient({
    send,
    // No browser sends a save: there is no limit to what outlives the page.
    leavingBytes: Number.POSITIVE_INFINITY,
    logo: { load: loadLogo },
    openTicks,
    openAlerts,
  })
  return desktop ? { ...client, desktop } : client
}
