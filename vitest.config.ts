import { defineConfig } from 'vitest/config'
import path from 'node:path'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    alias: { vscode: path.resolve(__dirname, './src/test/vscodeMock.ts') },
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    exclude: ['src/test/e2e/**'],
    server: {
      deps: {
        // Inline so Vite bundles it and resolves JSON imports (Node ESM requires import attribute for JSON)
        inline: ['@actions/workflow-parser'],
      },
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'html', 'json-summary', 'lcov'],
      include: ['src/lib/**/*.ts', 'src/types/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/main.tsx', 'src/App.tsx', 'src/vite-env.d.ts'],
    },
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
})
