import { createHash } from 'node:crypto'
import { expect, test } from 'vitest'
import { md5Hex, sha256 } from './hash'

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex')

const ofNode = (algorithm: 'md5' | 'sha256', text: string): string => createHash(algorithm).update(text).digest('hex')

// Texts of every size around the ends of a block, and long ones with characters of one to four bytes.
const TEXTS = [
  ...Array.from({ length: 301 }, (_, size) => Array.from({ length: size }, (_, at) => String.fromCharCode(32 + ((at * 7) % 95))).join('')),
  'añil, 10 € y una vela 🕯'.repeat(500),
  JSON.stringify({ notes: { 'SAN.MC': 'subió 日本' } }, null, 2).repeat(200),
  'a lone half \ud800 of a pair',
]

test('Should give the MD5 of the examples of RFC 1321', () => {
  expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e')
  expect(md5Hex('a')).toBe('0cc175b9c0f1b6a831c399e269772661')
  expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72')
  expect(md5Hex('message digest')).toBe('f96b697d7cb7938d525a2f31aaf161d0')
  expect(md5Hex('abcdefghijklmnopqrstuvwxyz')).toBe('c3fcd3d76192e4007dfb496cca67e13b')
  expect(md5Hex('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789')).toBe('d174ab98d277d9f5a5611c2c9f419d9f')
  expect(md5Hex('1234567890'.repeat(8))).toBe('57edf4a22be3c955ac49da2e2107b67a')
})

test('Should give the SHA-256 of the examples of FIPS 180-4', () => {
  expect(hex(sha256(''))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  expect(hex(sha256('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  expect(hex(sha256('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))).toBe(
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  )
})

test('Should give the same MD5 as Node for any text', () => {
  for (const text of TEXTS) expect(md5Hex(text), `${text.length} characters`).toBe(ofNode('md5', text))
})

test('Should give the same SHA-256 as Node for any text', () => {
  for (const text of TEXTS) expect(hex(sha256(text)), `${text.length} characters`).toBe(ofNode('sha256', text))
})
