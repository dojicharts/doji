import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'
import { HOST, serverPort } from './server/serverEnv.ts'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    proxy: { '/api': `http://${HOST}:${serverPort(process.env)}` },
  },
  test: {
    globalSetup: 'src/test/globalSetup.ts',
    exclude: [...configDefaults.exclude, 'experimentos/**'],
    projects: [
      { extends: true, test: { name: 'node', environment: 'node', include: ['**/*.test.ts'] } },
      {
        extends: true,
        test: { name: 'dom', environment: 'jsdom', include: ['**/*.test.tsx'], setupFiles: ['src/test/setup.ts'] },
      },
    ],
  },
})
