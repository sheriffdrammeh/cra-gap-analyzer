import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The UI calls only the public, read-only routes: GET /api/search and GET /api/requirement.
// Vite forwards /api to the local HTTP API, so the browser stays same-origin and the API
// needs no CORS changes. No auth header or token is ever added here.
const api = { '/api': { target: 'http://127.0.0.1:3000' } };

export default defineConfig({
  plugins: [react()],
  // Listen on loopback only, so the dev server is not reachable from the local network.
  server: { host: '127.0.0.1', proxy: api },
  preview: { host: '127.0.0.1', proxy: api },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // Each test stubs fetch itself; undo the stub after every test so none leaks into the next.
    unstubGlobals: true,
  },
});
