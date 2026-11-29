// MD5 is how Drive names the content of a file, and SHA-256 what the Google sign-in asks for. WebCrypto has no MD5, and
// its SHA-256 only answers later and only on secure pages, so both are written here (RFC 1321, FIPS 180-4).

const MD5_START = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]
const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]
const MD5_SINES = [
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
  0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
  0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
  0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
  0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
]

const SHA_START = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
const SHA_ROOTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]

const rotateLeft = (value: number, bits: number): number => (value << bits) | (value >>> (32 - bits))
const rotateRight = (value: number, bits: number): number => (value >>> bits) | (value << (32 - bits))

// The UTF-8 bytes of a text, a 1 bit, zeros and the length in bits, in whole blocks of 64 bytes.
const padded = (text: string, littleEndian: boolean): DataView => {
  const bytes = new TextEncoder().encode(text)
  const blocks = new Uint8Array((Math.floor((bytes.length + 8) / 64) + 1) * 64)
  blocks.set(bytes)
  blocks[bytes.length] = 0x80
  const view = new DataView(blocks.buffer)
  view.setBigUint64(blocks.length - 8, BigInt(bytes.length) * 8n, littleEndian)
  return view
}

const bytesOf = (words: number[], littleEndian: boolean): Uint8Array => {
  const view = new DataView(new ArrayBuffer(words.length * 4))
  words.forEach((word, index) => view.setUint32(index * 4, word >>> 0, littleEndian))
  return new Uint8Array(view.buffer)
}

const md5Step = (step: number, b: number, c: number, d: number): { mix: number; word: number } => {
  if (step < 16) return { mix: (b & c) | (~b & d), word: step }
  if (step < 32) return { mix: (d & b) | (~d & c), word: (5 * step + 1) % 16 }
  if (step < 48) return { mix: b ^ c ^ d, word: (3 * step + 5) % 16 }
  return { mix: c ^ (b | ~d), word: (7 * step) % 16 }
}

export const md5Hex = (text: string): string => {
  const view = padded(text, true)
  let hash = MD5_START
  for (let block = 0; block < view.byteLength; block += 64) {
    let [a, b, c, d] = hash
    for (let step = 0; step < 64; step += 1) {
      const { mix, word } = md5Step(step, b, c, d)
      const sum = (a + mix + MD5_SINES[step] + view.getUint32(block + word * 4, true)) | 0
      const turned = rotateLeft(sum, MD5_SHIFTS[(step >> 4) * 4 + (step % 4)])
      ;[a, b, c, d] = [d, (b + turned) | 0, b, c]
    }
    const mixed = [a, b, c, d]
    hash = hash.map((value, index) => (value + mixed[index]) | 0)
  }
  return Array.from(bytesOf(hash, true), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const shaSchedule = (view: DataView, block: number): number[] => {
  const words: number[] = []
  for (let step = 0; step < 64; step += 1) {
    if (step < 16) {
      words.push(view.getUint32(block + step * 4))
      continue
    }
    const near = words[step - 15]
    const last = words[step - 2]
    const first = rotateRight(near, 7) ^ rotateRight(near, 18) ^ (near >>> 3)
    const second = rotateRight(last, 17) ^ rotateRight(last, 19) ^ (last >>> 10)
    words.push((words[step - 16] + first + words[step - 7] + second) | 0)
  }
  return words
}

export const sha256 = (text: string): Uint8Array => {
  const view = padded(text, false)
  let hash = SHA_START
  for (let block = 0; block < view.byteLength; block += 64) {
    const words = shaSchedule(view, block)
    let [a, b, c, d, e, f, g, h] = hash
    for (let step = 0; step < 64; step += 1) {
      const high = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25)
      const one = (h + high + ((e & f) ^ (~e & g)) + SHA_ROOTS[step] + words[step]) | 0
      const low = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22)
      const two = (low + ((a & b) ^ (a & c) ^ (b & c))) | 0
      ;[a, b, c, d, e, f, g, h] = [(one + two) | 0, a, b, c, (d + one) | 0, e, f, g]
    }
    const mixed = [a, b, c, d, e, f, g, h]
    hash = hash.map((value, index) => (value + mixed[index]) | 0)
  }
  return bytesOf(hash, false)
}
