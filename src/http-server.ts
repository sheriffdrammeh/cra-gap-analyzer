// HTTP API for the analyzer, meant to run in a container behind nginx.
// Usage: npm run start:http   (after npm run build)
//
// Listens on port 3000 at LISTEN_HOST, default 127.0.0.1, so a local run is not reachable from
// the network. The Docker image sets LISTEN_HOST=0.0.0.0 (see the Dockerfile for why).
//
//   GET  /health                       liveness + database check
//   GET  /api/search?q=...&k=5         public; semantic search, query rewriting OFF (no paid API calls)
//   GET  /api/requirement?citation=... public; one requirement by exact citation
//   POST /api/assess {question}        Bearer ASSESS_TOKEN; calls the paid Anthropic API.
//                                      Disabled (404) when ASSESS_TOKEN is unset.
//
// /api/search and /api/assess return 503 while no requirement has an embedding: the database is
// not ready, which must not look like "no matches".
//
// Clients never see stack traces or internal error messages; those are logged server-side with
// secrets redacted. Tokens, keys and passwords are never logged.
import { createHash, timingSafeEqual } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { createServer, STATUS_CODES } from 'node:http';
import { pathToFileURL } from 'node:url';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError, type FastifyReply, type FastifyRequest } from 'fastify';
import * as z from 'zod';
import { assess, loadEvidence, type EvidenceFile } from './assess.js';
import { createPool } from './db.js';
import { embedQuery } from './embeddings.js';
import { getRequirement } from './requirements.js';
import { retrieve, type Queryable } from './retrieve.js';

const DEFAULT_HOST = '127.0.0.1';
const PORT = 3000;
const BODY_LIMIT = 10 * 1024;
const PUBLIC_RATE_LIMIT = 30; // per IP per minute
const ASSESS_RATE_LIMIT = 5; // per IP per minute
/** Candidates retrieved for an assessment (as in the MCP server). */
const ASSESS_K = 5;
/** A shorter ASSESS_TOKEN is refused: the endpoint stays disabled. */
const MIN_TOKEN_LENGTH = 32;

/** The address to listen on: LISTEN_HOST, or 127.0.0.1 when it is unset or empty. */
export function listenHost(env: NodeJS.ProcessEnv = process.env): string {
  return env.LISTEN_HOST?.trim() || DEFAULT_HOST;
}

// ---------- secrets ----------

/** Replace any secret value that appears in a log message. */
function redact(text: string): string {
  let out = text;
  for (const secret of [process.env.ANTHROPIC_API_KEY, process.env.POSTGRES_PASSWORD, process.env.ASSESS_TOKEN]) {
    if (secret && secret.length >= 4) out = out.split(secret).join('[redacted]');
  }
  return out;
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest();

/** The digest of ASSESS_TOKEN, or undefined when /api/assess is disabled. */
function assessTokenDigest(): { digest: Buffer | undefined; reason: string } {
  const token = process.env.ASSESS_TOKEN;
  if (!token) return { digest: undefined, reason: 'ASSESS_TOKEN is not set' };
  if (token.length < MIN_TOKEN_LENGTH) {
    return { digest: undefined, reason: `ASSESS_TOKEN is shorter than ${MIN_TOKEN_LENGTH} characters` };
  }
  return { digest: sha256(token), reason: '' };
}

/**
 * Constant-time check of an "Authorization: Bearer <token>" header. Both sides are hashed first so
 * timingSafeEqual always compares equal-length buffers and the token's length does not leak.
 */
function isAuthorized(header: string | undefined, expected: Buffer): boolean {
  const match = /^Bearer ([\x21-\x7e]+)$/.exec(header ?? '');
  // Still do one comparison on a missing or malformed header, so every rejection takes the same path.
  const given = sha256(match?.[1] ?? '');
  return timingSafeEqual(given, expected) && match !== null;
}

// ---------- input schemas ----------

const searchQuery = z.object({
  q: z.string().trim().min(1).max(500),
  k: z.coerce.number().int().min(1).max(10).default(5),
});

const requirementQuery = z.object({
  citation: z.string().trim().min(1).max(60),
});

const assessBody = z.strictObject({
  question: z.string().trim().min(1).max(500),
});

/** Validate input; on failure send a 400 with the field-level problems and return undefined. */
function parseInput<S extends z.ZodType>(schema: S, data: unknown, reply: FastifyReply): z.infer<S> | undefined {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  void reply.code(400).send({
    error: 'Invalid request',
    issues: result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
  });
  return undefined;
}

/** No requirement has an embedding: the database is not ready. 503, as /health, never an empty list. */
function sendNotReady(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  request.log.error('no requirement embeddings in the database: run the embed step');
  return reply.code(503).send({ error: 'Service unavailable' });
}

// ---------- server ----------

/** What the routes depend on; tests pass fakes so no database, model or paid API is touched. */
export interface AppDeps {
  pool: Queryable;
  retrieve: typeof retrieve;
  assess: typeof assess;
  getEvidence: () => Promise<EvidenceFile[]>;
}

/** Build the Fastify app with all routes registered; does not listen. */
export async function buildApp({ pool, retrieve, assess, getEvidence }: AppDeps) {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      // The default serializers do not log headers; this is a second line of defence.
      redact: { paths: ['req.headers.authorization', 'req.headers.cookie'], censor: '[redacted]' },
    },
    bodyLimit: BODY_LIMIT,
    // nginx is the only proxy: trust exactly one hop, so request.ip is the address nginx appended
    // to X-Forwarded-For and anything a client put earlier in that header is ignored.
    trustProxy: (_address: string, hop: number) => hop === 0,
    // Trust the proxy only for X-Forwarded-For: drop the other forwarded headers before Fastify
    // sees the request (it logs the request before any hook runs), so request.host,
    // request.protocol and request.port always come from the connection itself.
    serverFactory: (handler) =>
      createServer((req, res) => {
        delete req.headers['x-forwarded-host'];
        delete req.headers['x-forwarded-proto'];
        delete req.headers['x-forwarded-port'];
        handler(req, res);
      }),
  });

  // Public routes: 30 requests per minute per IP. Routes can override this in config.rateLimit.
  await app.register(rateLimit, { global: true, max: PUBLIC_RATE_LIMIT, timeWindow: '1 minute' });

  app.setErrorHandler((err: FastifyError, request, reply) => {
    const status = err.statusCode !== undefined && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    if (status === 500) {
      request.log.error({ code: err.code, message: redact(err.message), stack: redact(err.stack ?? '') }, 'request failed');
      return reply.code(500).send({ error: 'Internal server error' });
    }
    request.log.info({ code: err.code, status }, 'client error');
    // Only the rate limiter's message (which says when to retry) is passed through; any other
    // client error gets the standard reason phrase, never an internal message.
    const message = status === 429 ? err.message : (STATUS_CODES[status] ?? 'Bad request');
    return reply.code(status).send({ error: message });
  });

  app.setNotFoundHandler({ preHandler: app.rateLimit() }, (_request, reply) => {
    void reply.code(404).send({ error: 'Not found' });
  });

  app.get('/health', async (request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { status: 'ok' };
    } catch (err) {
      request.log.error(`health check: database unreachable: ${redact(err instanceof Error ? err.message : String(err))}`);
      return reply.code(503).send({ status: 'error' });
    }
  });

  app.get('/api/search', async (request, reply) => {
    const input = parseInput(searchQuery, request.query, reply);
    if (!input) return reply;
    // rewrite: false, so a public call never reaches the paid Anthropic API.
    const { results } = await retrieve(pool, input.q, input.k, { rewrite: false });
    if (results.length === 0) return sendNotReady(request, reply);
    return { results: results.map((r) => ({ citation: r.citation, similarity: r.similarity, body: r.body })) };
  });

  app.get('/api/requirement', async (request, reply) => {
    const input = parseInput(requirementQuery, request.query, reply);
    if (!input) return reply;
    const row = await getRequirement(pool, input.citation);
    if (!row) return reply.code(404).send({ error: 'Requirement not found' });
    return row;
  });

  const { digest: tokenDigest, reason } = assessTokenDigest();
  if (tokenDigest) {
    app.post(
      '/api/assess',
      {
        config: { rateLimit: { max: ASSESS_RATE_LIMIT, timeWindow: '1 minute' } },
        // preParsing runs after the rate limiter (an onRequest hook), so failed attempts count
        // against the limit, and before the body is read.
        preParsing: async (request, reply) => {
          if (!isAuthorized(request.headers.authorization, tokenDigest)) {
            request.log.warn('assess: missing or invalid bearer token');
            return reply.code(401).header('www-authenticate', 'Bearer').send({ error: 'Unauthorized' });
          }
        },
      },
      async (request, reply) => {
        const input = parseInput(assessBody, request.body, reply);
        if (!input) return reply;
        const { results } = await retrieve(pool, input.question, ASSESS_K, { rewrite: true });
        if (results.length === 0) return sendNotReady(request, reply);
        const a = await assess(
          input.question,
          results.map((r) => ({ citation: r.citation, body: r.body })),
          await getEvidence(),
        );
        return {
          citation: a.citation,
          verdict: a.verdict,
          rationale: a.rationale,
          evidence_file: a.evidence_file,
          evidence_quote: a.evidence_quote,
          flags: a.flags,
        };
      },
    );
    app.log.info('/api/assess enabled');
  } else {
    app.log.warn(`/api/assess disabled: ${reason}`);
  }

  return app;
}

async function main(): Promise<void> {
  const pool = createPool();

  // The evidence is fixed; read it once, on first use (retried if reading fails).
  let evidence: Promise<EvidenceFile[]> | undefined;
  const getEvidence = () => {
    evidence ??= loadEvidence().catch((err: unknown) => {
      evidence = undefined;
      throw err;
    });
    return evidence;
  };

  const app = await buildApp({ pool, retrieve, assess, getEvidence });
  pool.on('error', (err) => app.log.error(`idle database connection failed: ${redact(err.message)}`));

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info(`shutting down (${signal})`);
    try {
      await app.close();
      await pool.end();
    } catch (err) {
      app.log.error(`error during shutdown: ${redact(err instanceof Error ? err.message : String(err))}`);
    }
    // The embedding runtime can keep the event loop alive; exit explicitly.
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  // Load (and on first start, download) the embedding model before accepting traffic, so the
  // health check only passes once searches can be served.
  await embedQuery('warm up');
  app.log.info('embedding model loaded');

  await app.listen({ host: listenHost(), port: PORT });
}

/** True when this file was started directly (node dist/http-server.js), not imported by a test. */
function isEntryPoint(): boolean {
  const script = process.argv[1];
  if (!script) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(script)).href;
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  process.on('unhandledRejection', (err) => {
    process.stderr.write(`unhandled rejection: ${redact(err instanceof Error ? err.message : String(err))}\n`);
  });

  main().catch((err: unknown) => {
    process.stderr.write(`failed to start: ${redact(err instanceof Error ? err.message : String(err))}\n`);
    process.exit(1);
  });
}
