import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    fileParallelism: false,
    env: {
      // test DBs
      DATABASE_URL: 'postgres://app:secret@localhost:5432/app_test',
      REDIS_URL: 'redis://localhost:6379/1',
    },
  },
})