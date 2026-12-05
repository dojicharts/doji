import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Browser } from 'playwright-core'

// Nunca el Google Chrome del usuario (`channel: 'chrome'`): en macOS, mientras corre otro proceso de Google Chrome.app,
// aunque sea headless y con otro perfil, al abrir Chrome el sistema activa ese proceso y el del usuario no se abre (5/12/2026).
// Se usa un Chrome aparte: DOJI_CHROME, CORNERCASE_GPUI_CHROME o el chrome-headless-shell instalado en ~/.local/share.
const candidates = [
  process.env.DOJI_CHROME,
  process.env.CORNERCASE_GPUI_CHROME,
  join(homedir(), '.local/share/chrome-headless-shell/actual'),
].filter((path): path is string => Boolean(path))

export const browserPath = (): string => {
  const found = candidates.find((path) => existsSync(path))
  if (!found) {
    throw new Error(
      'No hay un Chrome aparte para las pruebas. Instala chrome-headless-shell (npx @puppeteer/browsers install chrome-headless-shell@stable) ' +
        'y apunta DOJI_CHROME a su ejecutable. No se usa el Google Chrome del usuario.',
    )
  }
  return realpathSync(found) // el ejecutable real: desde un enlace no encuentra su icudtl.dat
}

export const launchBrowser = (): Promise<Browser> => chromium.launch({ executablePath: browserPath(), headless: true })
