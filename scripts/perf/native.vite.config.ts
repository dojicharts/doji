// The window of the desktop app, built for the measurements: the simulated market in place of the network plugins and
// the probe before the app. The build that is released is apps/native/vite.config.ts, untouched.
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import base from '../../apps/native/vite.config'

const fakes = resolve(import.meta.dirname, 'nativeFakes.ts')
const probe = resolve(import.meta.dirname, 'nativeProbe.ts')
const main = resolve(import.meta.dirname, '../../apps/native/main.tsx')

export default defineConfig({
  ...base,
  resolve: { alias: { '@tauri-apps/plugin-http': fakes, '@tauri-apps/plugin-websocket': fakes } },
  // Names are kept to count the renders of each component.
  build: { ...base.build, rolldownOptions: { output: { keepNames: true } } },
  plugins: [
    ...(base.plugins ?? []),
    {
      name: 'doji-perf-probe',
      enforce: 'pre',
      transform: (code, id) => (id === main ? `import ${JSON.stringify(probe)}\n${code}` : null),
    },
  ],
})
