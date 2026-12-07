import { defineConfig } from 'vitest/config';
import { TEST_ENV } from './test/env.js';

export default defineConfig({
  test: {
    environment: 'node',
    env: { ...TEST_ENV },
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 180_000,
    include: ['test/**/*.test.ts'],
  },
});
