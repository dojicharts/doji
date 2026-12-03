import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The window of the desktop app: the interface and core in one page, with no server behind it.
export default defineConfig({
  plugins: [react()],
  root: import.meta.dirname,
  publicDir: resolve(import.meta.dirname, '../../packages/ui/public'),
  cacheDir: resolve(import.meta.dirname, '../../node_modules/.vite-native'),
  build: { outDir: resolve(import.meta.dirname, 'dist'), emptyOutDir: true },
  server: { host: '127.0.0.1', port: 1430, strictPort: true },
  clearScreen: false,
})
