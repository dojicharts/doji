// What the measuring scripts are asked for, refused before anything is built or started if it cannot be measured.
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

export const runsAsked = (text: string): number => {
  const runs = Number(text)
  if (!Number.isInteger(runs) || runs < 1) throw new Error(`--runs takes a whole number of 1 or more, not "${text}"`)
  return runs
}

export const oneOf = <T extends string>(option: string, value: string, known: readonly T[]): T => {
  if (!(known as readonly string[]).includes(value)) throw new Error(`--${option} takes ${known.join(' or ')}, not "${value}"`)
  return value as T
}

// A folder or an app given by its path, with the file that shows it was built.
export const built = (option: string, path: string, holds: string): string => {
  const folder = resolve(path)
  if (!existsSync(join(folder, holds))) throw new Error(`--${option}: there is no ${holds} in ${folder}`)
  return folder
}
