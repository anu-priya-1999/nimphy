import path from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    testTimeout: 30000,
    include: ['tests/storage/**/*.storage.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    hookTimeout: 30000,
    teardownTimeout: 30000,
    fileParallelism: false,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './apps/web'),
      '@nimphy/domain': path.resolve(__dirname, './packages/domain/src'),
      '@nimphy/calc-engine': path.resolve(__dirname, './packages/calc-engine/src'),
      '@nimphy/rules': path.resolve(__dirname, './packages/rules/src'),
      '@nimphy/ai': path.resolve(__dirname, './packages/ai/src'),
      '@nimphy/documents': path.resolve(__dirname, './packages/documents/src'),
      '@nimphy/payments': path.resolve(__dirname, './packages/payments/src'),
      '@nimphy/persistence': path.resolve(__dirname, './packages/persistence/src'),
    },
  },
});
