import { createServer } from 'node:net'
import { DEFAULT_PORT, HOST, serverPort } from './serverEnv'

// It only tries to listen, so whatever holds the port never receives a request.
export const isPortBusy = (port: number): Promise<boolean> =>
  new Promise((done, reject) => {
    const probe = createServer()
    probe.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') done(true)
      else reject(error)
    })
    probe.listen(port, HOST, () => probe.close(() => done(false)))
  })

const refusal = (port: number): string => {
  const other = port + 10
  return (
    `Port ${port} is already in use, probably by another doji, so "npm run dev" did not start: it could show or change that doji's data.\n` +
    `Close it, or set both a free PORT and a separate DOJI_DATA_DIR, for example: PORT=${other} DOJI_DATA_DIR=/tmp/doji-dev-${other} npm run dev`
  )
}

export const devRefusal = async (
  env: Record<string, string | undefined>,
  portBusy: (port: number) => Promise<boolean> = isPortBusy,
): Promise<string | null> => {
  const port = serverPort(env)
  try {
    if (await portBusy(port)) return refusal(port)
    // Without its own data folder, this run could share data/ with the doji on the default port.
    if (!env.DOJI_DATA_DIR && (await portBusy(DEFAULT_PORT))) return refusal(DEFAULT_PORT)
    return null
  } catch (error) {
    return `"npm run dev" did not start, because it could not check the port: ${(error as Error).message}`
  }
}
