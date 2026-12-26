// What the measurements write, and the before/after table made from it.
//   tsx scripts/perf/report.ts --before <a.json> [--before <b.json>] --after <c.json> [--after <d.json>]
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { loadavg, platform, release } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

// Every value measured of each metric, one for each run.
export type Report = { meta: Record<string, string>; metrics: Record<string, number[]> }

export type Summary = { median: number; min: number; max: number }

export const summarize = (values: number[]): Summary => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  const median = sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
  return { median, min: sorted[0], max: sorted[sorted.length - 1] }
}

export const merge = (reports: Report[]): Report => {
  const metrics: Record<string, number[]> = {}
  for (const report of reports) {
    for (const [name, values] of Object.entries(report.metrics)) (metrics[name] ??= []).push(...values)
  }
  return { meta: Object.assign({}, ...reports.map((report) => report.meta)), metrics }
}

export const add = (report: Report, name: string, value: number): void => {
  ;(report.metrics[name] ??= []).push(Math.round(value * 10) / 10)
}

const WORTH = 0.05

export type Change = { percent: number | null; verdict: 'lower' | 'higher' | 'same' }

// A metric has moved only if its median moved 5 % or more, and by more than its runs differ among themselves.
export const compare = (before: Summary, after: Summary): Change => {
  const difference = after.median - before.median
  const percent = before.median === 0 ? null : (difference / before.median) * 100
  const spread = Math.max(before.max - before.min, after.max - after.min)
  const moved = Math.abs(difference) > spread && Math.abs(difference) >= Math.abs(before.median) * WORTH && difference !== 0
  return { percent, verdict: moved ? (difference < 0 ? 'lower' : 'higher') : 'same' }
}

const number = (value: number): string => (Number.isInteger(value) ? value : Number(value.toFixed(1))).toLocaleString('en-US')

const cell = ({ median, min, max }: Summary): string => (min === max ? number(median) : `${number(median)} (${number(min)}–${number(max)})`)

const changeText = ({ percent, verdict }: Change): string => {
  if (percent === null) return verdict === 'same' ? '=' : verdict === 'lower' ? '↓' : '↑'
  const signed = `${percent > 0 ? '+' : ''}${percent.toFixed(0)} %`
  return verdict === 'same' ? `${signed} (ruido)` : `**${signed}**`
}

export const table = (before: Report, after: Report): string => {
  const names = Object.keys(before.metrics).filter((name) => after.metrics[name])
  const rows = names.map((name) => {
    const was = summarize(before.metrics[name])
    const is = summarize(after.metrics[name])
    return `| ${name} | ${cell(was)} | ${cell(is)} | ${changeText(compare(was, is))} |`
  })
  return ['| Métrica | Antes | Después | Cambio |', '|---|---:|---:|---:|', ...rows].join('\n')
}

const asked = (command: string, args: string[]): string => {
  try {
    return execFileSync(command, args, { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

// What the numbers depend on, apart from the code.
export const machine = (): Record<string, string> => ({
  date: new Date().toISOString(),
  // Of the measuring scripts: the app that was measured may be another, told in `app`.
  'tool commit': asked('git', ['rev-parse', '--short', 'HEAD']),
  system: platform() === 'darwin' ? `macOS ${asked('sw_vers', ['-productVersion'])}` : `${platform()} ${release()}`,
  node: process.version,
  power: platform() === 'darwin' ? (asked('pmset', ['-g', 'batt']).split('\n')[0] ?? 'unknown') : 'unknown',
  load: loadavg().map((load) => load.toFixed(1)).join(' '),
})

export const save = (report: Report, file: string): Promise<void> => writeFile(file, `${JSON.stringify(report, null, 1)}\n`)

const read = async (files: string[]): Promise<Report> =>
  merge(await Promise.all(files.map(async (file) => JSON.parse(await readFile(file, 'utf8')) as Report)))

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { before: { type: 'string', multiple: true }, after: { type: 'string', multiple: true } } })
  if (!values.before || !values.after) {
    console.error('Use: tsx scripts/perf/report.ts --before <a.json> --after <b.json>')
    process.exit(1)
  }
  console.log(table(await read(values.before), await read(values.after)))
}
