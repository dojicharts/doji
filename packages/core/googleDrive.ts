import { type GoogleFetch, googleError } from './googleAuth'
import { newId } from './random'

export type DriveFile = { id: string; hash: string; changedAt: number }

export type Drive = {
  email: () => Promise<string>
  findFolder: () => Promise<string | null>
  createFolder: () => Promise<string>
  findFile: (folderId: string) => Promise<DriveFile | null>
  fileInfo: (id: string) => Promise<DriveFile | null>
  download: (id: string) => Promise<string>
  create: (folderId: string, text: string, changedAt: number) => Promise<DriveFile>
  update: (id: string, text: string, changedAt: number) => Promise<DriveFile>
  // The checksums of the versions Drive keeps of a file, oldest first. Null when it cannot tell them all, or will not.
  revisions: (id: string) => Promise<string[] | null>
}

type DriveDeps = { fetch: GoogleFetch; api: string; token: (fresh?: boolean) => Promise<string> }

type Request = { method: string; headers?: Record<string, string>; body?: string | Uint8Array<ArrayBuffer> }

type Answer = { status: number; text: string; header: (name: string) => string | null }

type StoredFile = { id?: unknown; md5Checksum?: unknown; modifiedTime?: unknown; trashed?: unknown } | null

const FILE_FIELDS = 'id,md5Checksum,modifiedTime,trashed'
const FOLDER_NAME = 'doji'
const FOLDER_TYPE = 'application/vnd.google-apps.folder'
const FILE_NAME = 'state.json'
const FILE_TYPE = 'application/json'
const MAX_PAGES = 100
// Drive takes up to 5 MB in one multipart request. This is under that however the 5 MB are counted (5 MB or 5 MiB).
const MULTIPART_MAX_BYTES = 5_000_000
// Drive asks for the parts of a resumable upload in multiples of 256 KiB. No request carries more bytes than the largest
// one doji sent before (a copy of 5 MB), so the time a request may take does not get worse as the copy grows.
const CHUNK_BYTES = 4 * 1024 * 1024
// A refusal for asking too often, which passes.
const TOO_OFTEN = /limit_?exceeded/i

export const multipartBody = (metadata: object, text: string, boundary: string): string =>
  [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${FILE_TYPE}`,
    '',
    text,
    `--${boundary}--`,
    '',
  ].join('\r\n')

const jsonOf = <T>(answer: Answer): T => {
  if (answer.status < 200 || answer.status >= 300) throw googleError('unavailable')
  try {
    return JSON.parse(answer.text) as T
  } catch {
    throw googleError('unavailable')
  }
}

// Whether Drive will not answer this, now or later.
const refused = ({ status, text }: Answer): boolean => status === 400 || (status === 403 && !TOO_OFTEN.test(text))

const textIn = (value: unknown): string => {
  if (typeof value !== 'string' || value === '') throw googleError('unavailable')
  return value
}

const fileFrom = (stored: StoredFile): DriveFile => {
  const changedAt = Date.parse(textIn(stored?.modifiedTime))
  if (Number.isNaN(changedAt)) throw googleError('unavailable')
  return { id: textIn(stored?.id), hash: textIn(stored?.md5Checksum), changedAt }
}

export const createDrive = (deps: DriveDeps): Drive => {
  const attempt = async (url: string, request: Request, fresh: boolean): Promise<Answer> => {
    const headers = { ...request.headers, Authorization: `Bearer ${await deps.token(fresh)}` }
    try {
      const answer = await deps.fetch(url, { ...request, headers })
      return { status: answer.status, text: await answer.text(), header: (name) => answer.headers.get(name) }
    } catch {
      throw googleError('offline')
    }
  }

  const callAt = async (url: string, request: Request): Promise<Answer> => {
    const first = await attempt(url, request, false)
    return first.status === 401 ? attempt(url, request, true) : first
  }

  const call = (path: string, query: Record<string, string> = {}, request: Request = { method: 'GET' }): Promise<Answer> => {
    const search = new URLSearchParams(query).toString()
    return callAt(`${deps.api}${path}${search ? `?${search}` : ''}`, request)
  }

  // Drive may answer with empty pages before the one that holds the match, so none is found only after the last.
  const firstFound = async <T>(q: string, fields: string): Promise<T | undefined> => {
    let pageToken = ''
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const query = { q, fields: `nextPageToken,files(${fields})`, spaces: 'drive', ...(pageToken ? { pageToken } : {}) }
      const { files, nextPageToken } = jsonOf<{ files?: unknown; nextPageToken?: unknown }>(await call('/drive/v3/files', query))
      if (!Array.isArray(files)) throw googleError('unavailable')
      if (files.length > 0) return files[0] as T
      if (typeof nextPageToken !== 'string' || nextPageToken === '') return undefined
      pageToken = nextPageToken
    }
    throw googleError('unavailable')
  }

  // The session Drive opens for a copy over 5 MB, and then the copy in parts. A failure fails the upload: the next try of
  // doji opens a new session, and Drive applies none that was left unfinished.
  const resumable = async (method: string, path: string, metadata: object, bytes: Uint8Array<ArrayBuffer>): Promise<DriveFile> => {
    const start = await call(
      path,
      { uploadType: 'resumable', fields: FILE_FIELDS },
      {
        method,
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': FILE_TYPE,
          'X-Upload-Content-Length': String(bytes.length),
        },
        body: JSON.stringify(metadata),
      },
    )
    const location = start.header('Location')
    if (start.status !== 200 || !location) throw googleError('unavailable')
    // Neither the token nor the copy go anywhere but to Google.
    const session = new URL(location, deps.api)
    if (session.origin !== new URL(deps.api).origin) throw googleError('unavailable')

    let from = 0
    while (from < bytes.length) {
      const to = Math.min(from + CHUNK_BYTES, bytes.length)
      const answer = await callAt(session.href, {
        method: 'PUT',
        headers: { 'Content-Range': `bytes ${from}-${to - 1}/${bytes.length}` },
        body: bytes.subarray(from, to),
      })
      if (answer.status === 200 || answer.status === 201) return fileFrom(jsonOf<StoredFile>(answer))
      if (answer.status !== 308) throw googleError('unavailable')
      // Drive says up to which byte it has the copy, and the next part goes on from there.
      const received = /^bytes=0-(\d+)$/.exec(answer.header('Range') ?? '')
      const next = received ? Number(received[1]) + 1 : 0
      if (next <= from || next > to) throw googleError('unavailable')
      from = next
    }
    throw googleError('unavailable')
  }

  const upload = async (method: string, path: string, metadata: object, text: string): Promise<DriveFile> => {
    const bytes = new TextEncoder().encode(text)
    if (bytes.length > MULTIPART_MAX_BYTES) return resumable(method, path, metadata, bytes)
    const boundary = `doji-${newId()}`
    const answer = await call(
      path,
      { uploadType: 'multipart', fields: FILE_FIELDS },
      { method, headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipartBody(metadata, text, boundary) },
    )
    return fileFrom(jsonOf<StoredFile>(answer))
  }

  const filePath = (id: string): string => `/drive/v3/files/${encodeURIComponent(id)}`

  return {
    email: async () => {
      const about = jsonOf<{ user?: { emailAddress?: unknown } }>(await call('/drive/v3/about', { fields: 'user(emailAddress)' }))
      return textIn(about.user?.emailAddress)
    },
    findFolder: async () => {
      const folder = await firstFound<{ id?: unknown }>(
        `name = '${FOLDER_NAME}' and mimeType = '${FOLDER_TYPE}' and 'root' in parents and trashed = false`,
        'id',
      )
      return folder ? textIn(folder.id) : null
    },
    createFolder: async () => {
      const answer = await call(
        '/drive/v3/files',
        {},
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_TYPE }) },
      )
      return textIn(jsonOf<{ id?: unknown }>(answer).id)
    },
    findFile: async (folderId) => {
      const file = await firstFound<StoredFile>(`name = '${FILE_NAME}' and '${folderId}' in parents and trashed = false`, FILE_FIELDS)
      return file ? fileFrom(file) : null
    },
    fileInfo: async (id) => {
      const answer = await call(filePath(id), { fields: FILE_FIELDS })
      if (answer.status === 404) return null
      const stored = jsonOf<StoredFile>(answer)
      return stored?.trashed === true ? null : fileFrom(stored)
    },
    download: async (id) => {
      const answer = await call(filePath(id), { alt: 'media' })
      if (answer.status !== 200) throw googleError('unavailable')
      return answer.text
    },
    create: (folderId, text, changedAt) =>
      upload(
        'POST',
        '/upload/drive/v3/files',
        { name: FILE_NAME, parents: [folderId], mimeType: FILE_TYPE, modifiedTime: new Date(changedAt).toISOString() },
        text,
      ),
    update: (id, text, changedAt) =>
      upload('PATCH', `/upload${filePath(id)}`, { modifiedTime: new Date(changedAt).toISOString() }, text),
    revisions: async (id) => {
      const checksums: string[] = []
      let pageToken = ''
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const query = { fields: 'nextPageToken,revisions(md5Checksum)', pageSize: '1000', ...(pageToken ? { pageToken } : {}) }
        const answer = await call(`${filePath(id)}/revisions`, query)
        if (answer.status === 404 || refused(answer)) return null
        const { revisions, nextPageToken } = jsonOf<{ revisions?: unknown; nextPageToken?: unknown }>(answer)
        if (!Array.isArray(revisions)) throw googleError('unavailable')
        for (const revision of revisions as ({ md5Checksum?: unknown } | null)[]) {
          if (typeof revision?.md5Checksum !== 'string') return null
          checksums.push(revision.md5Checksum)
        }
        if (typeof nextPageToken !== 'string' || nextPageToken === '') return checksums
        pageToken = nextPageToken
      }
      throw googleError('unavailable')
    },
  }
}
