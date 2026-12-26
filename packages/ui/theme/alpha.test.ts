import { expect, test } from 'vitest'
import { readableTextOn, textOn, withAlpha } from './alpha'

test('Should turn a colour into its translucent version', () => {
  expect(withAlpha('#2962FF', 0.28)).toBe('rgba(41, 98, 255, 0.28)')
  expect(withAlpha('#7c5cff', 0.04)).toBe('rgba(124, 92, 255, 0.04)')
})

test('Should leave alone a colour it cannot read', () => {
  expect(withAlpha('rgba(1, 2, 3, 0.5)', 0.2)).toBe('rgba(1, 2, 3, 0.5)')
  expect(withAlpha('#FFF', 0.2)).toBe('#FFF')
})

test.each([
  ['#98C379', '#0E0D0C'],
  ['#A3BE8C', '#0E0D0C'],
  ['#B8BB26', '#0E0D0C'],
  ['#F38BA8', '#0E0D0C'],
  ['#F7768E', '#0E0D0C'],
  ['#FF5555', '#FFFFFF'],
  ['#FF9800', '#0E0D0C'],
  ['#3CC68A', '#FFFFFF'],
  ['#F23645', '#FFFFFF'],
  ['#089981', '#FFFFFF'],
  ['#7C5CFF', '#FFFFFF'],
  ['#000000', '#FFFFFF'],
  ['#FFFFFF', '#0E0D0C'],
])('Should write over %s in %s', (colour, text) => {
  expect(textOn(colour)).toBe(text)
})

test('Should write in white over a colour it cannot read', () => {
  expect(textOn('rgba(1, 2, 3, 0.5)')).toBe('#FFFFFF')
})

test.each([
  ['#5B9CF6', '#0E0D0C'],
  ['#268BD2', '#0E0D0C'],
  ['#CB4B16', '#FFFFFF'],
  ['#FF9800', '#0E0D0C'],
  ['#000000', '#FFFFFF'],
  ['#FFFFFF', '#0E0D0C'],
  ['rgba(1, 2, 3, 0.5)', '#FFFFFF'],
])('Should write over %s in the text with more contrast, %s', (colour, text) => {
  expect(readableTextOn(colour)).toBe(text)
})
