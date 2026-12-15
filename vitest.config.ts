import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Tests never call the Anthropic API or a database; make sure a key from .env cannot be used.
    env: { ANTHROPIC_API_KEY: '', POSTGRES_PASSWORD: '' },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
    },
  },
});
