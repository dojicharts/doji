import { decodeTick } from '../../../packages/core/provider/pricing'
import { log } from './log'

const BTC =
  'CgdCVEMtVVNEFSGca0cYsKqF4cFoIgNVU0QqA0NDQzApOAFFw1h/wEiAwJ2pkgJVqj5wR137aGhHZeCnHMV9JhtvR7ABgMCdqZIC2AEE4AGAwJ2pkgLoAYDAnamSAvIBA0JUQ4ECAAAAQFIvc0GJAgAAA8GroXFC9QLgpxzF/QLDWH/A'

export const probeDecode = (): void => {
  try {
    log(`decode: ${JSON.stringify(decodeTick(BTC))}`)
  } catch (error) {
    log(`decode: ${(error as Error).name}: ${(error as Error).message}`)
  }
}
