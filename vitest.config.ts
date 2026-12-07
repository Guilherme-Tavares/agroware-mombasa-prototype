import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// Testes unitários da camada de domínio (src/domain). Ambiente node: as
// funções são puras, sem DOM nem armazenamento. Separado do vite.config.ts
// para não carregar React nem o plugin do PWA nos testes.
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts'],
      exclude: ['src/domain/**/*.test.ts'],
      reporter: ['text', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
    },
  },
})
