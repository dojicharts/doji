import { devRefusal } from '../apps/server/devGuard'

const refusal = await devRefusal(process.env)

if (refusal) {
  console.error(refusal)
  process.exit(1)
}
