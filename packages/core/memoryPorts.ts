import type { DailyCloses } from './alertMonitor'
import type { AlertPlan, FiredElsewhere } from './alertPlan'
import type { AlertWatch, Clock, Files, GoogleReturn, HttpAnswer, HttpRequest, Ports, SecretName, SocketEvent, SocketLike } from './ports'
import { missingSecret } from './secrets'

// Ports that keep everything in memory and reach nothing outside, for the tests.

type Content = string | Uint8Array

type Timer = { at: number; run: () => void; every?: number }

export type Asked = { url: string; request?: HttpRequest }

export type MemorySocket = {
  url: string
  sent: string[]
  closed: boolean
  emit: (type: 'open' | 'message' | 'close' | 'error', event?: SocketEvent) => void
}

export const answerOf = (
  content: unknown,
  status = 200,
  type = 'application/json',
  headers: Record<string, string> = {},
): HttpAnswer => {
  const bytes = content instanceof Uint8Array ? content : new TextEncoder().encode(JSON.stringify(content))
  const text = new TextDecoder().decode(bytes)
  return {
    status,
    headers: {
      get: (name) => {
        const key = name.toLowerCase()
        if (key === 'content-type') return type
        return Object.entries(headers).find(([header]) => header.toLowerCase() === key)?.[1] ?? null
      },
    },
    json: async () => JSON.parse(text),
    text: async () => text,
    arrayBuffer: async () => new Uint8Array(bytes).buffer,
  }
}

// A clock that only moves when told to.
const createMemoryClock = (start: number) => {
  let now = start
  let last = 0
  const timers = new Map<number, Timer>()
  const add = (timer: Timer): number => {
    last += 1
    timers.set(last, timer)
    return last
  }
  const clock: Clock = {
    now: () => now,
    setTimer: (run, ms) => add({ at: now + ms, run }),
    clearTimer: (timer) => {
      timers.delete(timer as number)
    },
    every: (run, ms) => {
      const id = add({ at: now + ms, run, every: ms })
      return () => {
        timers.delete(id)
      }
    },
  }
  // Runs, in their order, the timers that come due while the time passes.
  const advance = (ms: number): void => {
    const end = now + ms
    for (;;) {
      const due = [...timers].filter(([, timer]) => timer.at <= end).sort(([, a], [, b]) => a.at - b.at)[0]
      if (!due) break
      const [id, timer] = due
      now = timer.at
      if (timer.every) timers.set(id, { ...timer, at: timer.at + timer.every })
      else timers.delete(id)
      timer.run()
    }
    now = end
  }
  return { clock, advance }
}

const createMemoryFiles = (now: () => number) => {
  const kept = new Map<string, { content: Content; at: number }>()
  const files: Files = {
    readText: async (name) => {
      const content = kept.get(name)?.content
      if (content === undefined) return null
      return typeof content === 'string' ? content : new TextDecoder().decode(content)
    },
    readBytes: async (name) => {
      const content = kept.get(name)?.content
      if (content === undefined) return null
      return typeof content === 'string' ? new TextEncoder().encode(content) : content
    },
    write: async (name, content) => {
      kept.set(name, { content, at: now() })
    },
    copy: async (from, to) => {
      const found = kept.get(from)
      if (!found) throw new Error(`There is no file ${from}`)
      kept.set(to, { content: found.content, at: now() })
    },
    remove: async (name) => {
      kept.delete(name)
    },
    list: async (folder) => {
      const start = folder ? `${folder}/` : ''
      const inside = [...kept.keys()].filter((name) => name.startsWith(start))
      return [...new Set(inside.map((name) => name.slice(start.length).split('/')[0]))]
    },
    changedAt: async (name) => kept.get(name)?.at ?? null,
  }
  return { files, names: (): string[] => [...kept.keys()].sort() }
}

export const createMemoryAlertWatch = () => {
  const box = {
    plans: [] as AlertPlan[],
    closes: [] as { symbol: string; daily: DailyCloses | null }[],
    recorded: [] as { ids: string[]; plan: AlertPlan }[],
    waiting: [] as FiredElsewhere[],
    listeners: new Set<(fired: FiredElsewhere[]) => void>(),
    failing: false,
  }
  const refuse = async (): Promise<void> => {
    if (box.failing) throw new Error('no watcher')
  }
  const watch: AlertWatch = {
    plan: async (plan) => {
      await refuse()
      box.plans.push(plan)
    },
    closes: async (symbol, daily) => {
      await refuse()
      box.closes.push({ symbol, daily })
    },
    pending: async () => {
      await refuse()
      return box.waiting
    },
    recorded: async (ids, plan) => {
      await refuse()
      box.recorded.push({ ids, plan })
      box.waiting = box.waiting.filter((item) => !ids.includes(item.event.id))
    },
    onFired: (listener) => {
      box.listeners.add(listener)
      return () => {
        box.listeners.delete(listener)
      }
    },
  }
  const fire = (fired: FiredElsewhere[]): void => {
    box.waiting = [...box.waiting, ...fired]
    box.listeners.forEach((listener) => listener(fired))
  }
  return { watch, box, fire }
}

export const createMemoryPorts = (
  options: {
    now?: number
    answer?: (url: string, request?: HttpRequest) => HttpAnswer
    alertWatch?: AlertWatch
    googleReturn?: GoogleReturn
  } = {},
) => {
  const { clock, advance } = createMemoryClock(options.now ?? Date.parse('2026-11-24T12:00:00Z'))
  const { files, names } = createMemoryFiles(clock.now)
  const secrets = new Map<SecretName, string>()
  const asked: Asked[] = []
  const sockets: MemorySocket[] = []
  const sessions = { opened: 0 }

  const openSocket = (url: string): SocketLike => {
    const listeners = new Map<string, ((event: SocketEvent) => void)[]>()
    const socket: MemorySocket = {
      url,
      sent: [],
      closed: false,
      emit: (type, event = {}) => (listeners.get(type) ?? []).forEach((listener) => listener(event)),
    }
    sockets.push(socket)
    return {
      send: (data) => {
        socket.sent.push(data)
      },
      close: () => {
        socket.closed = true
      },
      addEventListener: (type, listener) => {
        listeners.set(type, [...(listeners.get(type) ?? []), listener])
      },
    }
  }

  const ports: Ports = {
    // Without an answer to give, there is no connection.
    http: async (url, request) => {
      asked.push({ url, request })
      if (!options.answer) throw new Error('no connection')
      return options.answer(url, request)
    },
    openSocket,
    files,
    secrets: (name) => ({
      load: async () => {
        const value = secrets.get(name)
        if (value === undefined) throw missingSecret(name)
        return JSON.parse(value)
      },
      save: async (value) => {
        secrets.set(name, JSON.stringify(value))
      },
      clear: async () => {
        secrets.delete(name)
      },
    }),
    clock,
    openYahooSession: async () => {
      sessions.opened += 1
      return { crumb: 'crumb', headers: {} }
    },
    ...(options.alertWatch ? { alertWatch: options.alertWatch } : {}),
    ...(options.googleReturn ? { googleReturn: options.googleReturn } : {}),
  }

  return { ports, advance, names, secrets, asked, sockets, sessions }
}
