import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

type Platform = { signature: string; url: string }
export type Manifest = { version: string; notes: string; pub_date: string; platforms: Record<string, Platform> }

const KINDS: { ends: string; keys: string[] }[] = [
  { ends: '_universal.app.tar.gz', keys: ['darwin-aarch64', 'darwin-x86_64', 'darwin-aarch64-app', 'darwin-x86_64-app'] },
  { ends: '_x64-setup.exe', keys: ['windows-x86_64', 'windows-x86_64-nsis'] },
  { ends: '_amd64.AppImage', keys: ['linux-x86_64-appimage'] },
  { ends: '_amd64.deb', keys: ['linux-x86_64-deb'] },
  { ends: '.x86_64.rpm', keys: ['linux-x86_64-rpm'] },
]

export const updateManifest = (input: {
  files: string[]
  signatureOf: (name: string) => string | undefined
  tag: string
  version: string
  repository: string
  date: Date
}): Manifest => {
  const platforms: Record<string, Platform> = {}
  for (const kind of KINDS) {
    const found = input.files.filter((name) => name.endsWith(kind.ends))
    if (found.length !== 1) throw new Error(`Expected one file ending in ${kind.ends} and found ${found.length}`)
    const name = found[0]
    const signature = input.signatureOf(name)?.trim()
    if (!signature) throw new Error(`${name} has no signature`)
    const url = `https://github.com/${input.repository}/releases/download/${input.tag}/${encodeURIComponent(name)}`
    for (const key of kind.keys) platforms[key] = { signature, url }
  }
  return {
    version: input.version,
    notes: `https://github.com/${input.repository}/releases/tag/${input.tag}`,
    pub_date: input.date.toISOString(),
    platforms,
  }
}

const listFiles = (folder: string): { name: string; path: string }[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listFiles(join(folder, entry.name)) : [{ name: entry.name, path: join(folder, entry.name) }],
  )

export const readInstallers = (folder: string): { files: string[]; signatureOf: (name: string) => string | undefined } => {
  const all = listFiles(folder)
  return {
    files: all.map((file) => file.name),
    signatureOf: (name) => {
      const sig = all.find((file) => file.name === `${name}.sig`)
      return sig ? readFileSync(sig.path, 'utf8') : undefined
    },
  }
}

if (import.meta.main) {
  const [folder, tag, version, repository] = process.argv.slice(2)
  if (!folder || !tag || !version || !repository) {
    console.error('Usage: node scripts/updateManifest.ts <folder> <tag> <version> <owner/repo>')
    process.exit(1)
  }
  try {
    const manifest = updateManifest({
      ...readInstallers(folder),
      tag,
      version,
      repository,
      date: new Date(),
    })
    console.log(JSON.stringify(manifest, null, 2))
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
