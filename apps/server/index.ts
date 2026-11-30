import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import sirv from 'sirv'
import { createDoji } from '../../packages/core/createDoji'
import { GOOGLE_CALLBACK_PATH, googleClientFrom, googleUrlsFrom } from '../../packages/core/googleClient'
import { withTimeout } from '../../packages/core/net'
import packageJson from '../../package.json' with { type: 'json' }
import { createNodeClock } from './node/clock'
import { createNodeFiles } from './node/files'
import { createNodeHttp } from './node/http'
import { createNodeSecrets } from './node/secrets'
import { openNodeSocket } from './node/socket'
import { createNodeYahooSession } from './node/yahooSession'
import { createRequestListener } from './requestListener'
import { HOST, dataDirFrom, offlineFrom, serverPort, testHooksOn } from './serverEnv'

const PORT = serverPort(process.env)
const REQUEST_TIMEOUT_MS = 8000
const dataDir = dataDirFrom(process.env)
const distDir = resolve('dist')

const doji = createDoji(
  {
    http: createNodeHttp(REQUEST_TIMEOUT_MS),
    openSocket: openNodeSocket,
    files: createNodeFiles(dataDir),
    secrets: createNodeSecrets(dataDir),
    clock: createNodeClock(),
    openYahooSession: createNodeYahooSession(withTimeout((url, init) => fetch(url, init), REQUEST_TIMEOUT_MS)),
  },
  {
    version: packageJson.version,
    google: {
      client: googleClientFrom(process.env),
      urls: googleUrlsFrom(process.env),
      redirectUri: `http://${HOST}:${PORT}${GOOGLE_CALLBACK_PATH}`,
    },
    apis: {
      telegram: process.env.DOJI_TELEGRAM_API ?? 'https://api.telegram.org',
      twelveData: process.env.DOJI_TWELVE_API ?? 'https://api.twelvedata.com',
      alphaVantage: process.env.DOJI_ALPHA_VANTAGE_API ?? 'https://www.alphavantage.co',
      finnhub: process.env.DOJI_FINNHUB_API ?? 'https://finnhub.io/api/v1',
    },
    offline: offlineFrom(process.env),
    testHooks: testHooksOn(process.env),
    logError: (message, error) => console.error(message, error),
  },
)

const serveStatic = sirv(distDir, { single: true, dev: true })

const server = createServer(createRequestListener({ doji, serveStatic, isBuilt: () => existsSync(distDir) }))

server.on('error', (error) => {
  console.error(`Could not start on http://${HOST}:${PORT}: ${error.message}`)
  process.exit(1)
})

server.listen(PORT, HOST, () => {
  console.log(`doji at http://${HOST}:${PORT}`)
  console.log(`data in ${dataDir}`)
  doji.start()
})
