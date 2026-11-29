import { decodeTick } from '../../../server/provider/pricing'
import { log } from './log'

const BTC =
  'CgdCVEMtVVNEFSGca0cYsKqF4cFoIgNVU0QqA0NDQzApOAFFw1h/wEiAwJ2pkgJVqj5wR137aGhHZeCnHMV9JhtvR7ABgMCdqZIC2AEE4AGAwJ2pkgLoAYDAnamSAvIBA0JUQ4ECAAAAQFIvc0GJAgAAA8GroXFC9QLgpxzF/QLDWH/A'

// Debe ejecutarse antes de abrir el stream: instala el apaño de Buffer.
export const probeDecode = (): void => {
  try {
    log(`decode: sin apaño -> ${JSON.stringify(decodeTick(BTC))}`)
  } catch (error) {
    log(`decode: sin apaño -> ${(error as Error).name}: ${(error as Error).message}`)
  }
  const shim = globalThis as unknown as { Buffer?: unknown }
  shim.Buffer ??= { from: (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) }
  log(`decode: con apaño -> ${JSON.stringify(decodeTick(BTC))}`)
}
