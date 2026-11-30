import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { expect, test } from 'vitest'

const ROOT = resolve(import.meta.dirname, '../..')
// Nothing listens here, so the program can never reach a doji that is running.
const NO_DOJI = 'http://127.0.0.1:9'

// The second path is the one registered before the program moved to apps/mcp.
test.each(['apps/mcp/index.ts', 'mcp/index.ts'])('Should tell AI apps the version in package.json when they start %s', async (entry) => {
  const { version } = JSON.parse(await readFile(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }
  const client = new Client({ name: 'version-test', version: '1' })
  // The SDK hands the program only a few variables: without these, what tsx writes would outlive the test run.
  const temporary = tmpdir()
  try {
    await client.connect(
      new StdioClientTransport({
        command: resolve(ROOT, 'node_modules/.bin/tsx'),
        args: [resolve(ROOT, entry)],
        env: { DOJI_URL: NO_DOJI, TMPDIR: temporary, TEMP: temporary, TMP: temporary },
      }),
    )
    expect(client.getServerVersion()?.version).toBe(version)
  } finally {
    await client.close()
  }
}, 20_000)
