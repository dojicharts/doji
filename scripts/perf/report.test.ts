import { expect, it } from 'vitest'
import { compare, merge, summarize, table } from './report'

it('Should give the median, the least and the most of the runs', () => {
  expect(summarize([5, 1, 3])).toEqual({ median: 3, min: 1, max: 5 })
  expect(summarize([4, 1, 3, 2])).toEqual({ median: 2.5, min: 1, max: 4 })
})

it('Should put together the runs of several reports', () => {
  const one = { meta: {}, metrics: { cpu: [1, 2] } }
  const other = { meta: {}, metrics: { cpu: [3] } }

  expect(merge([one, other]).metrics.cpu).toEqual([1, 2, 3])
})

it('Should call a change only what is 5 % or more and past what the runs differ', () => {
  expect(compare(summarize([100, 101, 102]), summarize([80, 81, 82])).verdict).toBe('lower')
  expect(compare(summarize([100, 101, 102]), summarize([120, 121, 122])).verdict).toBe('higher')
  expect(compare(summarize([100, 130, 160]), summarize([80, 110, 140])).verdict).toBe('same')
  expect(compare(summarize([100, 100, 100]), summarize([97, 97, 97])).verdict).toBe('same')
})

it('Should make a table with the change of each metric both have', () => {
  const before = { meta: {}, metrics: { cpu: [100, 110, 105], only: [1] } }
  const after = { meta: {}, metrics: { cpu: [50, 52, 51] } }

  expect(table(before, after).split('\n').slice(2)).toEqual(['| cpu | 105 (100–110) | 51 (50–52) | **-51 %** |'])
})
