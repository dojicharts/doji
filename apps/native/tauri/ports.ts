import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { fetch } from '@tauri-apps/plugin-http'
import WebSocket from '@tauri-apps/plugin-websocket'
import { withTimeout } from '../../../packages/core/net'
import type { Ports } from '../../../packages/core/ports'
import type { PendingWork } from '../pendingWork'
import { createTauriAlertWatch } from './alertWatch'
import { createWindowClock } from './clock'
import { createTauriFiles } from './files'
import { createTauriGoogleReturn } from './googleReturn'
import { createTauriSecrets } from './secrets'
import { createTauriSocket } from './socket'
import { createTauriYahooSession } from './yahooSession'

const REQUEST_TIMEOUT_MS = 8000

type Init = NonNullable<Parameters<typeof fetch>[1]> & { signal: AbortSignal }

export const createTauriPorts = (work: PendingWork): Ports => {
  const http = withTimeout((url: string, init: Init) => fetch(url, init), REQUEST_TIMEOUT_MS)
  const files = createTauriFiles(invoke)
  return {
    http,
    openSocket: createTauriSocket((url) => WebSocket.connect(url)),
    files: {
      ...files,
      write: (name, content, how) => work.track(files.write(name, content, how)),
      copy: (from, to) => work.track(files.copy(from, to)),
      remove: (name) => work.track(files.remove(name)),
    },
    secrets: createTauriSecrets(invoke),
    clock: createWindowClock(),
    openYahooSession: createTauriYahooSession(http),
    alertWatch: createTauriAlertWatch(invoke, listen),
    googleReturn: createTauriGoogleReturn(invoke),
  }
}
