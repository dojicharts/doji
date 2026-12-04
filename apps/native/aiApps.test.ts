import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js'
import { expect, test } from 'vitest'
import { answerOf, createMemoryPorts } from '../../packages/core/memoryPorts'
import type { Ports } from '../../packages/core/ports'
import { createDojiServer } from '../../packages/mcp/tools'
import type { DojiApi } from '../../packages/mcp/dojiApi'
import { type AiHost, aiToolsFor, createAiHost, createPageTransport } from './aiApps'
import { type Launch, dojiOptionsFor, openDoji } from './openDoji'
import { createPendingWork } from './pendingWork'

const MAC: Launch = { system: 'macos', home: '/Users/ana', env: {}, dataDir: null, offline: false, testHooks: false, googleApi: null }

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

const opened = (change: (ports: Ports) => Ports = (ports) => ports, answer?: Parameters<typeof createMemoryPorts>[0]) => {
  const memory = createMemoryPorts(answer)
  const work = createPendingWork()
  const { client, askDoji } = openDoji(change(memory.ports), { ...dojiOptionsFor(MAC, '0.1.0'), systemLanguages: () => ['en-US'] }, work)
  const host = createAiHost({ makeServer: aiToolsFor(askDoji, '0.1.0') })
  return { client, work, memory, host }
}

// What an AI app does through the bridge: each message goes to the host, and what it answers comes back.
const appOver = (host: AiHost, session = 'a'): Transport => {
  const transport: Transport = {
    start: async () => undefined,
    close: async () => undefined,
    send: async (message: JSONRPCMessage) => {
      const answer = await host.handle(session, JSON.stringify(message))
      if (answer !== null) transport.onmessage?.(JSON.parse(answer) as JSONRPCMessage)
    },
  }
  return transport
}

const connected = async (host: AiHost, session = 'a'): Promise<Client> => {
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(appOver(host, session))
  return client
}

const textOf = (result: unknown): string => (result as { content: { text: string }[] }).content[0].text

const NO_API = new Proxy({}, { get: () => async () => undefined }) as DojiApi

test('Should list the same tools as the program of the repo doji', async () => {
  const { host } = opened()
  const client = await connected(host)
  const listed = (await client.listTools()).tools.map((tool) => tool.name).sort()
  const repo = new Client({ name: 'repo', version: '1' })
  const [near, far] = InMemoryTransport.createLinkedPair()
  await Promise.all([createDojiServer({ api: NO_API, newId: () => 'x', version: '0.1.0' }).connect(far), repo.connect(near)])
  const expected = (await repo.listTools()).tools.map((tool) => tool.name).sort()
  expect(listed).toEqual(expected)
  for (const name of ['get_watchlists', 'create_watchlist', 'add_to_watchlist', 'scan_watchlist', 'get_chart']) expect(listed).toContain(name)
})

test('Should create a watchlist that the interface reads at once', async () => {
  const { host, client: page } = opened()
  const client = await connected(host)
  const result = await client.callTool({ name: 'create_watchlist', arguments: { name: 'Desde la IA' } })
  expect(result.isError).toBeFalsy()
  expect((await page.getState()).watchlists.map((list) => list.name)).toContain('Desde la IA')
})

test('Should have quitting wait for what the AI saves', async () => {
  const { host, work, memory } = opened((ports) => ({
    ...ports,
    files: {
      ...ports.files,
      write: async (name, content, how) => {
        await pause(30)
        await ports.files.write(name, content, how)
      },
    },
  }))
  const client = await connected(host)
  void client.callTool({ name: 'create_watchlist', arguments: { name: 'Desde la IA' } })
  await pause(10)
  await work.settled()
  expect(memory.names()).toContain('state.json')
})

test('Should keep two AI apps apart even with the same request ids', async () => {
  const { host } = opened()
  const [first, second] = await Promise.all([host.handle('a', ping(1)), host.handle('b', ping(1))])
  expect(JSON.parse(first as string)).toMatchObject({ id: 1, result: {} })
  expect(JSON.parse(second as string)).toMatchObject({ id: 1, result: {} })
  const one = await connected(host, 'one')
  const two = await connected(host, 'two')
  const [named, other] = await Promise.all([
    one.callTool({ name: 'create_watchlist', arguments: { name: 'Uno' } }),
    two.callTool({ name: 'create_watchlist', arguments: { name: 'Dos' } }),
  ])
  expect(textOf(named)).toContain('Uno')
  expect(textOf(other)).toContain('Dos')
})

const ping = (id: number): string => JSON.stringify({ jsonrpc: '2.0', id, method: 'ping' })

test('Should answer nothing to a notification, and an error to text that is not JSON or to a batch', async () => {
  const { host } = opened()
  expect(await host.handle('a', JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }))).toBeNull()
  expect(JSON.parse((await host.handle('a', 'not json')) as string)).toEqual({
    jsonrpc: '2.0',
    id: null,
    error: { code: -32700, message: 'Parse error' },
  })
  expect(JSON.parse((await host.handle('a', `[${ping(1)}]`)) as string).error.code).toBe(-32600)
  expect(JSON.parse((await host.handle('a', '3')) as string).error.code).toBe(-32600)
})

test('Should forget the oldest session beyond the limit', async () => {
  const closed: string[] = []
  let made = 0
  const host = createAiHost({
    limit: 2,
    makeServer: () => {
      const name = `server-${(made += 1)}`
      const server = createDojiServer({ api: NO_API, newId: () => 'x', version: '0.1.0' })
      const close = server.close.bind(server)
      server.close = async () => {
        closed.push(name)
        await close()
      }
      return server
    },
  })
  await host.handle('a', ping(1))
  await host.handle('b', ping(1))
  await host.handle('a', ping(2))
  await host.handle('c', ping(1))
  expect(closed).toEqual(['server-2'])
  await host.handle('b', ping(3))
  expect(made).toBe(4)
})

test('Should answer a missing symbol with the same text as the repo doji', async () => {
  const { host } = opened(undefined, { answer: () => answerOf({ quoteSummary: { result: null, error: { code: 'Not Found' } } }, 404) })
  const client = await connected(host)
  const result = await client.callTool({ name: 'get_company_profile', arguments: { symbol: 'ZZZZ' } })
  expect(textOf(result)).toBe('Yahoo has no company data for ZZZZ.')
})

test('Should hand the server only the answers to its requests', async () => {
  const transport = createPageTransport()
  const heard: JSONRPCMessage[] = []
  transport.onmessage = (message) => {
    heard.push(message)
    void transport.send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' })
    void transport.send({ jsonrpc: '2.0', id: 1, result: {} })
  }
  const answer = await transport.deliver({ jsonrpc: '2.0', id: 1, method: 'ping' })
  expect(answer).toEqual({ jsonrpc: '2.0', id: 1, result: {} })
  expect(heard).toHaveLength(1)
})

test('Should answer nothing at once to a request that was cancelled', async () => {
  const transport = createPageTransport()
  transport.onmessage = () => undefined
  const running = transport.deliver({ jsonrpc: '2.0', id: 4, method: 'tools/call' })
  expect(await transport.deliver({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 4 } })).toBeNull()
  expect(await running).toBeNull()
})

test('Should answer an error with its id to what asks for an answer and is no request', async () => {
  const transport = createPageTransport()
  transport.onmessage = () => undefined
  const invalid = { id: 5, method: 'ping' } as unknown as JSONRPCMessage
  expect(await transport.deliver(invalid)).toEqual({ jsonrpc: '2.0', id: 5, error: { code: -32600, message: 'Invalid request' } })
  const noId = { jsonrpc: '2.0', id: null, method: 'ping' } as unknown as JSONRPCMessage
  expect(await transport.deliver(noId)).toEqual({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } })
})

test('Should answer a request that is running with an error when its session is closed', async () => {
  const transport = createPageTransport()
  transport.onmessage = () => undefined
  const running = transport.deliver({ jsonrpc: '2.0', id: 9, method: 'tools/call' })
  await transport.close()
  expect(await running).toMatchObject({ jsonrpc: '2.0', id: 9, error: { code: -32603 } })
})
