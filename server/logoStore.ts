import { jsonFile } from './files'
import type { Files } from './ports'

export type Logo = { bytes: Uint8Array; contentType: string }

export type LogoStore = { get: (symbol: string) => Promise<Logo | null> }

export type LogoSource = (symbol: string) => Promise<string | null>

export type ImageFetchLike = (
  url: string,
  init: { headers: Record<string, string> },
) => Promise<{
  status: number
  headers: { get: (name: string) => string | null }
  arrayBuffer: () => Promise<ArrayBuffer>
}>

type Meta = { fetchedAt: string; contentType: string | null; version?: string }

type Lookup = { logo: Logo | null; certain: boolean }

const DAY_MS = 24 * 60 * 60 * 1000
const KEEP_MS = 30 * DAY_MS
const MISSING_MS = 7 * DAY_MS
const MAX_BYTES = 512 * 1024
const LOGO_HOSTS = ['static2.finnhub.io', 's.yimg.com', 'financialmodelingprep.com']
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const IMAGE_HEADERS = { 'User-Agent': 'Mozilla/5.0' }

export const isAllowedLogoUrl = (url: string): boolean => {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && LOGO_HOSTS.includes(parsed.hostname)
  } catch {
    return false
  }
}

export const createImageFetcher =
  (fetchLike: ImageFetchLike) =>
  async (url: string): Promise<Logo | null> => {
    if (!isAllowedLogoUrl(url)) return null
    const response = await fetchLike(url, { headers: IMAGE_HEADERS })
    const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (response.status !== 200 || !IMAGE_TYPES.includes(contentType)) return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length === 0 || bytes.length > MAX_BYTES) return null
    return { bytes, contentType }
  }

export const createLogoStore = (deps: {
  sources: LogoSource[]
  fetchImage: (url: string) => Promise<Logo | null>
  files: Files
  now: () => Date
  version?: string
}): LogoStore => {
  const inFlight = new Map<string, Promise<Logo | null>>()
  let queue: Promise<unknown> = Promise.resolve()

  const namesFor = (symbol: string) => {
    const base = encodeURIComponent(symbol)
    return { image: `${base}.img`, meta: `${base}.json` }
  }

  const readMeta = async (symbol: string): Promise<Meta | null> => {
    try {
      const parsed = (await jsonFile(deps.files, namesFor(symbol).meta).load()) as Partial<Meta> | null
      if (!parsed || typeof parsed.fetchedAt !== 'string') return null
      return {
        fetchedAt: parsed.fetchedAt,
        contentType: typeof parsed.contentType === 'string' ? parsed.contentType : null,
        version: typeof parsed.version === 'string' ? parsed.version : undefined,
      }
    } catch {
      return null
    }
  }

  const readSaved = async (symbol: string, meta: Meta | null): Promise<Logo | null> => {
    if (!meta?.contentType) return null
    try {
      const bytes = await deps.files.readBytes(namesFor(symbol).image)
      return bytes ? { bytes, contentType: meta.contentType } : null
    } catch {
      return null
    }
  }

  const save = async (symbol: string, logo: Logo | null): Promise<void> => {
    const names = namesFor(symbol)
    if (logo) await deps.files.write(names.image, logo.bytes, { flushed: false })
    const meta: Meta = { fetchedAt: deps.now().toISOString(), contentType: logo?.contentType ?? null, version: deps.version }
    await deps.files.write(names.meta, JSON.stringify(meta), { flushed: false })
  }

  const lookup = async (symbol: string): Promise<Lookup> => {
    let certain = true
    for (const source of deps.sources) {
      try {
        const url = await source(symbol)
        const logo = url ? await deps.fetchImage(url) : null
        if (logo) return { logo, certain: true }
      } catch {
        certain = false
      }
    }
    return { logo: null, certain }
  }

  const enqueue = (task: () => Promise<Lookup>): Promise<Lookup> => {
    const run = queue.then(task, task)
    queue = run.catch(() => undefined)
    return run
  }

  const isFresh = (meta: Meta, saved: Logo | null): boolean => {
    const age = deps.now().getTime() - Date.parse(meta.fetchedAt)
    if (meta.version !== deps.version) return false
    if (meta.contentType) return saved !== null && age < KEEP_MS
    return age < MISSING_MS
  }

  const load = async (symbol: string): Promise<Logo | null> => {
    const meta = await readMeta(symbol)
    const saved = await readSaved(symbol, meta)
    if (meta && isFresh(meta, saved)) return saved
    const found = await enqueue(() => lookup(symbol))
    if (found.logo) {
      await save(symbol, found.logo)
      return found.logo
    }
    if (saved && found.certain) await save(symbol, saved)
    if (saved) return saved
    if (found.certain) await save(symbol, null)
    return null
  }

  const get = (symbol: string): Promise<Logo | null> => {
    const key = symbol.toUpperCase()
    const running = inFlight.get(key)
    if (running) return running
    const started = load(key).finally(() => inFlight.delete(key))
    inFlight.set(key, started)
    return started
  }

  return { get }
}
