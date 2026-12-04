import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import packageJson from '../../package.json' with { type: 'json' }
import { createDojiApi } from '../../packages/mcp/dojiApi'
import { createDojiServer } from '../../packages/mcp/tools'
import { newId } from '../../packages/ui/domain/newId'

const DEFAULT_URL = 'http://127.0.0.1:4780'

const url = process.env.DOJI_URL ?? DEFAULT_URL

const server = createDojiServer({
  api: createDojiApi({ baseUrl: url, unreachable: `doji is not running at ${url}. Start it with "npm start" in the doji folder.` }),
  newId,
  version: packageJson.version,
})

await server.connect(new StdioServerTransport())
