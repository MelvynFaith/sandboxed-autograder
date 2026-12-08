import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // The Content-Security-Policy has no data: source for images or fonts, and Vite would inline any
    // asset under 4 KiB as a data: URL. Every asset stays a file.
    assetsInlineLimit: 0,
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:8080',
        ws: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    testTimeout: 10_000,
    maxWorkers: 2,
    // Used by `npm test -- --coverage` (CI). NFR-07 asks for at least 70%; these sit a few points
    // below the measured 86% statements, 82% branches, 90% functions and 87% lines.
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      thresholds: { statements: 80, branches: 75, functions: 85, lines: 80 },
    },
  },
})
