import { expect, test } from 'vitest'
import { aiSetups } from './aiSetup'

const textFor = (setup: Parameters<typeof aiSetups>[0], app: string): string => aiSetups(setup).find((one) => one.app === app)?.text ?? ''

const MAC = { command: "/Applications/Ana's apps/doji.app/Contents/MacOS/doji", args: ['--mcp'], system: 'macos' as const }

test('Should quote a Mac path with spaces and quotes for the shell', () => {
  expect(textFor(MAC, 'claudeCode')).toBe(`claude mcp add --scope user doji -- '/Applications/Ana'\\''s apps/doji.app/Contents/MacOS/doji' --mcp`)
  expect(textFor(MAC, 'copilot')).toBe(`copilot mcp add doji -- '/Applications/Ana'\\''s apps/doji.app/Contents/MacOS/doji' --mcp`)
})

test('Should escape the backslashes of Windows in JSON and TOML', () => {
  const windows = { command: 'C:\\Users\\Ana Perez\\AppData\\Local\\doji\\doji.exe', args: ['--mcp'], system: 'windows' as const }
  expect(JSON.parse(textFor(windows, 'claudeDesktop'))).toEqual({ mcpServers: { doji: { command: windows.command, args: ['--mcp'] } } })
  expect(textFor(windows, 'claudeDesktop')).toContain('C:\\\\Users\\\\Ana Perez')
  expect(textFor(windows, 'codex')).toBe('[mcp_servers.doji]\ncommand = "C:\\\\Users\\\\Ana Perez\\\\AppData\\\\Local\\\\doji\\\\doji.exe"\nargs = ["--mcp"]')
  expect(textFor(windows, 'claudeCode')).toBe('claude mcp add --scope user doji -- "C:\\Users\\Ana Perez\\AppData\\Local\\doji\\doji.exe" --mcp')
})

test('Should name the AppImage on Linux', () => {
  const linux = { command: '/home/ana/Apps/doji_0.2.0_amd64.AppImage', args: ['--mcp'], system: 'linux' as const }
  expect(textFor(linux, 'claudeCode')).toBe("claude mcp add --scope user doji -- '/home/ana/Apps/doji_0.2.0_amd64.AppImage' --mcp")
  expect(textFor(linux, 'other')).toBe('/home/ana/Apps/doji_0.2.0_amd64.AppImage\n--mcp')
})

test('Should offer a text for every AI app', () => {
  expect(aiSetups(MAC).map((one) => one.app)).toEqual(['claudeCode', 'claudeDesktop', 'codex', 'copilot', 'other'])
})
