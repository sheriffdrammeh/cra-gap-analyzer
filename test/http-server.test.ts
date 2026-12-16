// HTTP tests with fastify.inject: no port, no database, no embedding model, no Anthropic API.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { assess } from '../src/assess.js';
import { buildApp, listenHost, type AppDeps } from '../src/http-server.js';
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

/** retrieve on a database where no requirement has an embedding: always an empty list. */
const emptyDatabaseRetrieve = () =>
  vi.fn<typeof retrieve>(async () => ({ query: '', results: [] }) as unknown as Awaited<ReturnType<typeof retrieve>>);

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

  describe('database not ready (no requirement embeddings)', () => {
    const rebuildWithEmptyDatabase = async () => {
      await app.close();
      deps = fakeDeps({ retrieve: emptyDatabaseRetrieve() });
      app = await buildApp(deps);
    };

    it('GET /api/search returns 503, not an empty result list', async () => {
      await rebuildWithEmptyDatabase();
      const res = await app.inject({ method: 'GET', url: '/api/search?q=encryption' });
      expect(res.statusCode).toBe(503);
      // Exact body: no "results" key, no hint about the embed step.
      expect(res.json()).toEqual({ error: 'Service unavailable' });
      expect(res.body).not.toMatch(/embed/i);
      expectNoInternals(res.body);
    });

    it('POST /api/assess returns 503 and never runs the assessment', async () => {
      await rebuildWithEmptyDatabase();
      const res = await assessRequest(`Bearer ${TOKEN}`);
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ error: 'Service unavailable' });
      expect(res.body).not.toMatch(/embed/i);
      expectNoInternals(res.body);
      expect(deps.assess).not.toHaveBeenCalled();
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

// fastify.inject never opens a socket, so the bind address is tested through listenHost,
// the function main() passes to app.listen.
describe('listenHost', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('defaults to 127.0.0.1 when LISTEN_HOST is unset', () => {
    expect(listenHost({})).toBe('127.0.0.1');
  });

  it('defaults to 127.0.0.1 when LISTEN_HOST is empty or blank', () => {
    expect(listenHost({ LISTEN_HOST: '' })).toBe('127.0.0.1');
    expect(listenHost({ LISTEN_HOST: '   ' })).toBe('127.0.0.1');
  });

  it('uses LISTEN_HOST when it is set', () => {
    expect(listenHost({ LISTEN_HOST: '0.0.0.0' })).toBe('0.0.0.0');
  });

  it('ignores HOST, which some shells set to the machine name', () => {
    expect(listenHost({ HOST: '0.0.0.0' })).toBe('127.0.0.1');
  });

  it('reads process.env when called without arguments, as main() does', () => {
    vi.stubEnv('LISTEN_HOST', undefined);
    expect(listenHost()).toBe('127.0.0.1');
    vi.stubEnv('LISTEN_HOST', '0.0.0.0');
    expect(listenHost()).toBe('0.0.0.0');
  });
});
