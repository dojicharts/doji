// getRandomValues is there wherever doji may run; randomUUID is missing on pages served without TLS.
export const randomBytes = (size: number): Uint8Array => crypto.getRandomValues(new Uint8Array(size))

// A random UUID (version 4).
export const newId = (): string => {
  const bytes = randomBytes(16)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
