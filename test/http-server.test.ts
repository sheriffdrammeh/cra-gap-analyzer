// HTTP tests with fastify.inject: no port, no database, no embedding model, no Anthropic API.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { assess } from '../src/assess.js';
import { buildApp, type AppDeps } from '../src/http-server.js';
import type { retrieve } from '../src/retrieve.js';

const TOKEN = 'test-token-0123456789abcdefghijklmnopqrstuvwxyz';
const SECRET_MESSAGE = 'connect ECONNREFUSED 10.0.0.5:5432 password=hunter2';

type App = Awaited<ReturnType<typeof buildApp>>;

function fakeDeps(overrides: Partial<AppDeps> = {}): AppDeps {
  const retrieveFake = vi.fn<typeof retrieve>(async () => ({
    results: [{ citation: 'Annex I, Part I (2)(e)', body: 'confidentiality', similarity: 0.9 }],
  }) as unknown as Awaited<ReturnType<typeof retrieve>>);
  const assessFake = vi.fn<typeof assess>(async () => ({
    citation: 'Annex I, Part I (2)(e)',
    verdict: 'Not met',
    rationale: 'Planned only.',
    evidence_file: null,
    evidence_quote: null,
    flags: [],
    model: 'fake',
    cached: false,
  }));
  return {
    pool: { query: vi.fn(async () => ({ rows: [] })) } as unknown as AppDeps['pool'],
    retrieve: retrieveFake,
    assess: assessFake,
    getEvidence: vi.fn(async () => []),
    ...overrides,
  };
}

/** No response may carry a stack trace, a source path or an internal error message. */
function expectNoInternals(body: string): void {
  expect(body).not.toMatch(/\bat .+:\d+:\d+/);
  expect(body).not.toMatch(/stack/i);
  expect(body).not.toMatch(/\.(ts|js):\d+/);
  expect(body).not.toContain('node_modules');
  expect(body).not.toContain('hunter2');
  expect(body).not.toContain('ECONNREFUSED');
}

describe('http server', () => {
  let app: App;
  let deps: AppDeps;

  beforeEach(async () => {
    vi.stubEnv('ASSESS_TOKEN', TOKEN);
    vi.stubEnv('LOG_LEVEL', 'silent');
    deps = fakeDeps();
    app = await buildApp(deps);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  const assessRequest = (authorization?: string, payload: unknown = { question: 'Is data encrypted?' }) =>
    app.inject({
      method: 'POST',
      url: '/api/assess',
      headers: authorization === undefined ? {} : { authorization },
      payload: payload as object,
    });

  describe('POST /api/assess authentication', () => {
    it('returns 401 without a token', async () => {
      const res = await assessRequest();
      expect(res.statusCode).toBe(401);
      expect(res.headers['www-authenticate']).toBe('Bearer');
      expect(res.json()).toEqual({ error: 'Unauthorized' });
      expect(deps.retrieve).not.toHaveBeenCalled();
      expect(deps.assess).not.toHaveBeenCalled();
    });

    it('returns 401 with a wrong token', async () => {
      const res = await assessRequest(`Bearer ${TOKEN}x`);
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: 'Unauthorized' });
      expect(deps.assess).not.toHaveBeenCalled();
    });

    it('returns 401 for a malformed authorization header', async () => {
      expect((await assessRequest(TOKEN)).statusCode).toBe(401);
      expect((await assessRequest(`Basic ${TOKEN}`)).statusCode).toBe(401);
    });

    it('accepts the right token (with fakes for retrieval and assessment)', async () => {
      const res = await assessRequest(`Bearer ${TOKEN}`);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ citation: 'Annex I, Part I (2)(e)', verdict: 'Not met', flags: [] });
      expect(deps.retrieve).toHaveBeenCalledWith(deps.pool, 'Is data encrypted?', 5, { rewrite: true });
    });

    it('counts failed auth attempts towards the rate limit (429)', async () => {
      for (let i = 0; i < 5; i++) {
        expect((await assessRequest(i % 2 ? 'Bearer wrong' : undefined)).statusCode).toBe(401);
      }
      const limited = await assessRequest();
      expect(limited.statusCode).toBe(429);
      // Even the right token is limited now.
      expect((await assessRequest(`Bearer ${TOKEN}`)).statusCode).toBe(429);
      expectNoInternals(limited.body);
      expect(deps.assess).not.toHaveBeenCalled();
    });
  });

  describe('request bodies', () => {
    it('rejects a body over the 10 KB limit with 413', async () => {
      const res = await assessRequest(`Bearer ${TOKEN}`, { question: 'x'.repeat(11 * 1024) });
      expect(res.statusCode).toBe(413);
      expect(res.json()).toEqual({ error: 'Payload Too Large' });
      expect(deps.assess).not.toHaveBeenCalled();
    });

    it('checks the token before reading the body (oversized unauthenticated body gets 401)', async () => {
      const res = await assessRequest(undefined, { question: 'x'.repeat(11 * 1024) });
      expect(res.statusCode).toBe(401);
    });

    it('rejects invalid JSON with 400 and no parser internals', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/assess',
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
        payload: '{"question": ',
      });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'Bad Request' });
      expectNoInternals(res.body);
    });

    it('rejects unknown fields with field-level issues', async () => {
      const res = await assessRequest(`Bearer ${TOKEN}`, { question: 'q', extra: 1 });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: 'Invalid request' });
    });
  });

  describe('error responses', () => {
    it('hides the message and stack of an internal error (500)', async () => {
      await app.close();
      deps = fakeDeps({
        retrieve: vi.fn<typeof retrieve>(async () => {
          throw new Error(SECRET_MESSAGE);
        }),
      });
      app = await buildApp(deps);

      const res = await assessRequest(`Bearer ${TOKEN}`);
      expect(res.statusCode).toBe(500);
      expect(res.json()).toEqual({ error: 'Internal server error' });
      expectNoInternals(res.body);
    });

    it('hides internal errors on public routes too', async () => {
      await app.close();
      deps = fakeDeps({
        retrieve: vi.fn<typeof retrieve>(async () => {
          throw new Error(SECRET_MESSAGE);
        }),
      });
      app = await buildApp(deps);

      const res = await app.inject({ method: 'GET', url: '/api/search?q=encryption' });
      expect(res.statusCode).toBe(500);
      expect(res.json()).toEqual({ error: 'Internal server error' });
      expectNoInternals(res.body);
    });

    it('returns a plain 404 for unknown routes', async () => {
      const res = await app.inject({ method: 'GET', url: '/does-not-exist' });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'Not found' });
    });
  });

  it('disables /api/assess (404) when ASSESS_TOKEN is too short', async () => {
    await app.close();
    vi.stubEnv('ASSESS_TOKEN', 'short');
    app = await buildApp(fakeDeps());
    const res = await assessRequest(`Bearer short`);
    expect(res.statusCode).toBe(404);
  });
});
