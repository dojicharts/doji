import { expect, test } from 'vitest'
import { base64Url, bytesFromBase64 } from './base64'

const decodeLowBytesWithBuffer = (text: string): number[] => {
  // Node 26.15 can skip wide characters that 26.13 decoded using their low bytes.
  const narrow = Buffer.from(text, 'latin1').toString('latin1')
  return [...Buffer.from(narrow, 'base64')]
}

// A fixed sequence, so that a failure can be repeated.
const makeDraw = (seed: number) => {
  let value = seed
  return (below: number): number => {
    value = (value * 48271) % 2_147_483_647
    return value % below
  }
}

const SIGNS = [...'ABCxyz019+/-_= \n\t!.,%*é€\u0000', '\u{1F600}', 'Ł', 'Ľ']

test('Should read the bytes of a text in either base64 alphabet, padded or not', () => {
  expect([...bytesFromBase64('aG9sYQ==')]).toEqual([104, 111, 108, 97])
  expect([...bytesFromBase64('aG9sYQ')]).toEqual([104, 111, 108, 97])
  expect([...bytesFromBase64('+/8=')]).toEqual([251, 255])
  expect([...bytesFromBase64('-_8')]).toEqual([251, 255])
  expect([...bytesFromBase64('')]).toEqual([])
})

test('Should use the low bytes of wide characters for base64 digits and padding', () => {
  expect([...bytesFromBase64('\nŁzé!B')]).toEqual([3, 48])
  expect([...bytesFromBase64('QUĽJD')]).toEqual([65])
  expect([...bytesFromBase64('QU😀JD')]).toEqual([65])
})

test('Should match the Buffer decoding of low bytes in text that is not clean base64', () => {
  const odd = ['=', '====', 'a', 'ab', 'abc', 'abcde', 'ab=cd', ' aG9s\nYQ== ', 'no es base64 ni un mensaje', '!!!!', 'aG9s€YQ', 'QUJD====QUJD']
  for (const text of odd) expect([...bytesFromBase64(text)], JSON.stringify(text)).toEqual(decodeLowBytesWithBuffer(text))
})

test('Should match the Buffer decoding of low bytes in arbitrary text', () => {
  const draw = makeDraw(7)
  for (let run = 0; run < 5_000; run += 1) {
    const text = Array.from({ length: draw(40) }, () => SIGNS[draw(SIGNS.length)]).join('')
    expect([...bytesFromBase64(text)], JSON.stringify(text)).toEqual(decodeLowBytesWithBuffer(text))
  }
})

test('Should write bytes in the URL-safe alphabet without padding, as Node does', () => {
  const draw = makeDraw(11)
  for (let size = 0; size <= 100; size += 1) {
    const bytes = Uint8Array.from({ length: size }, () => draw(256))
    expect(base64Url(bytes)).toBe(Buffer.from(bytes).toString('base64url'))
  }
  expect(base64Url(new Uint8Array([251, 255]))).toBe('-_8')
})
