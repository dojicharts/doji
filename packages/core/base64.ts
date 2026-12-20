const WIDE = /[\u0100-\uffff]/g
const OUTSIDE_ALPHABET = /[^A-Za-z0-9+/]/g

const lowByte = (char: string): string => String.fromCharCode(char.charCodeAt(0) & 0xff)

// Reads the low byte of each UTF-16 code unit. Accepts both base64 alphabets with or without padding,
// stops at the first "=", and skips bytes outside the alphabets before it.
export const bytesFromBase64 = (text: string): Uint8Array => {
  const narrow = text.replace(WIDE, lowByte)
  const clean = narrow.split('=', 1)[0].replaceAll('-', '+').replaceAll('_', '/').replace(OUTSIDE_ALPHABET, '')
  // A single character left over holds no whole byte, and atob refuses it.
  const whole = clean.length % 4 === 1 ? clean.slice(0, -1) : clean
  return Uint8Array.from(atob(whole), (char) => char.charCodeAt(0))
}

export const base64Url = (bytes: Uint8Array): string =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
