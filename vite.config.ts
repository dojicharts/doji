import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import type { ProxyOptions } from 'vite'
import { configDefaults, defineConfig } from 'vitest/config'
import { HOST, serverPort } from './apps/server/serverEnv.ts'

const toTheServer = (target: string): ProxyOptions => ({
  target,
  changeOrigin: true,
  configure: (proxy) => {
    proxy.on('proxyRes', (answer, _req, res) => {
      answer.on('close', () => {
        if (!answer.complete) res.destroy()
      })
    })
  },
})

export default defineConfig({
  plugins: [react()],
  // The page's sources. The cache and the build stay in the folders at the root, which Vite would otherwise move inside it
  // or, for the build, not empty before writing.
  root: resolve(import.meta.dirname, 'packages/ui'),
  cacheDir: resolve(import.meta.dirname, 'node_modules/.vite'),
  build: { outDir: resolve(import.meta.dirname, 'dist'), emptyOutDir: true },
  server: {
    host: '127.0.0.1',
    // The paths of doji's API have no extension. The page's files in packages/ui/api have one, and stay with Vite.
    proxy: { '^/api/[^.?]*(\\?|$)': toTheServer(`http://${HOST}:${serverPort(process.env)}`) },
  },
  test: {
    // The tests of every part, not only those below the root above.
    root: import.meta.dirname,
    globalSetup: 'packages/ui/test/globalSetup.ts',
    exclude: [...configDefaults.exclude, 'experimentos/**', 'apps/native/src-tauri/target/**'],
    projects: [
      { extends: true, test: { name: 'node', environment: 'node', include: ['**/*.test.ts'] } },
      {
        extends: true,
        test: { name: 'dom', environment: 'jsdom', include: ['**/*.test.tsx'], setupFiles: ['packages/ui/test/setup.ts'] },
      },
    ],
  },
})
