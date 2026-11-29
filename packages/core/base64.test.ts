import { expect, test } from 'vitest'
import { base64Url, bytesFromBase64 } from './base64'

const asBuffer = (text: string): number[] => [...Buffer.from(text, 'base64')]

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

test('Should read the same bytes as Node from a text that is not clean base64', () => {
  const odd = ['=', '====', 'a', 'ab', 'abc', 'abcde', 'ab=cd', ' aG9s\nYQ== ', 'no es base64 ni un mensaje', '!!!!', 'aG9s€YQ', 'QUJD====QUJD']
  for (const text of odd) expect([...bytesFromBase64(text)], JSON.stringify(text)).toEqual(asBuffer(text))
})

test('Should read the same bytes as Node from any text', () => {
  const draw = makeDraw(7)
  for (let run = 0; run < 5_000; run += 1) {
    const text = Array.from({ length: draw(40) }, () => SIGNS[draw(SIGNS.length)]).join('')
    expect([...bytesFromBase64(text)], JSON.stringify(text)).toEqual(asBuffer(text))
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
