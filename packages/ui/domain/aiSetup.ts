export type AiApp = 'claudeCode' | 'claudeDesktop' | 'codex' | 'copilot' | 'other'

export const AI_APPS: AiApp[] = ['claudeCode', 'claudeDesktop', 'codex', 'copilot', 'other']

export type AiSetup = { command: string; args: string[]; system: 'macos' | 'windows' | 'linux' }

// The path as a terminal reads it as one word: single quotes on Mac and Linux, double quotes on Windows.
const quoted = (word: string, system: AiSetup['system']): string =>
  system === 'windows' ? `"${word}"` : `'${word.replaceAll("'", "'\\''")}'`

// What to paste in each AI app, with the program that is this very app.
export const aiSetups = ({ command, args, system }: AiSetup): { app: AiApp; text: string }[] => {
  const line = [quoted(command, system), ...args].join(' ')
  return [
    { app: 'claudeCode', text: `claude mcp add --scope user doji -- ${line}` },
    { app: 'claudeDesktop', text: JSON.stringify({ mcpServers: { doji: { command, args } } }, null, 2) },
    // A JSON string is also a valid TOML basic string.
    { app: 'codex', text: `[mcp_servers.doji]\ncommand = ${JSON.stringify(command)}\nargs = ${JSON.stringify(args)}` },
    { app: 'copilot', text: `copilot mcp add doji -- ${line}` },
    { app: 'other', text: [command, ...args].join('\n') },
  ]
}
