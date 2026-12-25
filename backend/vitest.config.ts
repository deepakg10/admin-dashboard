import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    fileParallelism: false, // the test files share one database when TEST_DATABASE_URL is set
    testTimeout: 20_000,
    hookTimeout: 30_000,
    coverage: { include: ['src/**'], exclude: ['src/index.ts'], thresholds: { lines: 90 } },
  },
})
