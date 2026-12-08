// MCP server (stdio) exposing requirement search, lookup and product assessment.
// Usage: npm run mcp    (an MCP client starts this process and talks to it over stdin/stdout)
// stdout carries only the MCP protocol; every log line goes to stderr, with the API key and the
// database password redacted. One database connection is opened at startup and closed on shutdown.
import './mcp-stdio-setup.js'; // must stay first: keeps stdout clean, moves to the project root
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type pg from 'pg';
import * as z from 'zod';
import { assess, loadEvidence, type EvidenceFile } from './assess.js';
import { connect } from './db.js';
import { retrieve } from './retrieve.js';

const SERVER_NAME = 'cra-gap-analyzer';
const SERVER_VERSION = '1.0.0';
/** Candidates retrieved for assess_product. */
const ASSESS_K = 5;

// ---------- logging (stderr only, secrets redacted) ----------

function redact(text: string): string {
  let out = text;
  for (const secret of [process.env.ANTHROPIC_API_KEY, process.env.POSTGRES_PASSWORD]) {
    if (secret && secret.length >= 4) out = out.split(secret).join('[redacted]');
  }
  return out;
}

function log(message: string): void {
  process.stderr.write(`[${SERVER_NAME}] ${redact(message)}\n`);
}

const errorMessage = (err: unknown) => redact(err instanceof Error ? err.message : String(err));

// ---------- results ----------

function ok(data: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }], structuredContent: data };
}

function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

/** Run a tool body; any exception becomes a tool error with a redacted message. */
async function runTool(name: string, body: () => Promise<CallToolResult>): Promise<CallToolResult> {
  const started = Date.now();
  try {
    const result = await body();
    log(`${name}: ${result.isError ? 'error' : 'ok'} in ${Date.now() - started} ms`);
    return result;
  } catch (err) {
    const message = errorMessage(err);
    log(`${name}: failed in ${Date.now() - started} ms: ${message}`);
    return fail(message);
  }
}

// ---------- input and output schemas ----------

const question = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .describe('A question in plain language, 1-500 characters.');

const searchInput = z.strictObject({
  question: question.describe(
    'What to look for, in plain language (1-500 characters), e.g. "do we need to ship security updates automatically?"',
  ),
  k: z.number().int().min(1).max(10).default(5).describe('How many requirements to return, 1-10. Default 5.'),
  rewrite: z
    .boolean()
    .default(true)
    .describe(
      'Rewrite the question into CRA vocabulary with an LLM before searching (better matches; calls the paid Anthropic API unless the rewrite is cached). Default true.',
    ),
});

const searchOutput = z.object({
  query: z.string().describe('The text actually searched: the rewritten question, or the question itself if rewrite was false.'),
  rewritten: z.boolean(),
  results: z.array(
    z.object({
      citation: z.string(),
      similarity: z.number().describe('Cosine similarity between query and requirement, higher is closer.'),
      body: z.string(),
    }),
  ),
});

const getInput = z.strictObject({
  citation: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .describe('The exact citation of a requirement, as returned by search_requirements, e.g. "Annex I, Part I (2)(e)".'),
});

const getOutput = z.object({ citation: z.string(), body: z.string(), source: z.string() });

const assessInput = z.strictObject({
  question: question.describe(
    'A question about whether the SecureSense product meets a CRA requirement, 1-500 characters, e.g. "is data stored on the device encrypted?"',
  ),
});

const assessOutput = z.object({
  citation: z.string().nullable().describe('The requirement the question was judged against.'),
  verdict: z.string().nullable().describe('"Met", "Partially met", "Not met" or "Not applicable".'),
  rationale: z.string().nullable().describe('One sentence explaining the verdict.'),
  evidence_file: z.string().nullable().describe('The evidence file the quote comes from, or null.'),
  evidence_quote: z.string().nullable().describe('A sentence quoted verbatim from evidence_file, or null.'),
  flags: z
    .array(z.string())
    .describe('Validation failures (e.g. ungrounded_quote, invalid_citation). Empty means every check passed.'),
});

// ---------- server ----------

function createServer(db: pg.Client): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  // The evidence is fixed; read it once, on first use (retried if reading fails).
  let evidence: Promise<EvidenceFile[]> | undefined;
  const getEvidence = () => {
    evidence ??= loadEvidence().catch((err: unknown) => {
      evidence = undefined;
      throw err;
    });
    return evidence;
  };

  server.registerTool(
    'search_requirements',
    {
      title: 'Search CRA requirements',
      description:
        'Semantic search over the essential cybersecurity requirements of the EU Cyber Resilience Act ' +
        '(Regulation (EU) 2024/2847, Annex I). Use it to find which requirements relate to a topic or question ' +
        'when you do not know the exact citation. Returns the query that was searched and the k closest ' +
        'requirements, best first, each with its citation, similarity score and full text. It does not judge ' +
        'any product; use assess_product for that. With rewrite=true (the default) the question is first ' +
        'rephrased by an LLM, which calls the paid Anthropic API unless that question was rewritten before; ' +
        'set rewrite=false for a free search on the question as written.',
      inputSchema: searchInput,
      outputSchema: searchOutput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    (args) =>
      runTool('search_requirements', async () => {
        const { query, results } = await retrieve(db, args.question, args.k, { rewrite: args.rewrite });
        if (results.length === 0) return fail('No requirement embeddings in the database: run `npm run embed` first.');
        return ok({
          query,
          rewritten: args.rewrite,
          results: results.map((r) => ({ citation: r.citation, similarity: r.similarity, body: r.body })),
        });
      }),
  );

  server.registerTool(
    'get_requirement',
    {
      title: 'Get a CRA requirement by citation',
      description:
        'Look up one essential requirement of the EU Cyber Resilience Act (Annex I) by its exact citation, ' +
        'e.g. "Annex I, Part I (2)(e)", and return its full text. Use it when you already have a citation, ' +
        'for example from search_requirements or assess_product. The citation must match exactly; if it is ' +
        'not found, use search_requirements to find the right one. Free: no API calls.',
      inputSchema: getInput,
      outputSchema: getOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool('get_requirement', async () => {
        const { rows } = await db.query<{ citation: string; body: string; source: string }>(
          'SELECT citation, body, source FROM requirements WHERE citation = $1',
          [args.citation],
        );
        const row = rows[0];
        if (!row) {
          return fail(
            `Requirement not found: no requirement has the citation "${args.citation}". ` +
              'Citations look like "Annex I, Part I (2)(e)"; use search_requirements to find one.',
          );
        }
        return ok({ citation: row.citation, body: row.body, source: row.source });
      }),
  );

  server.registerTool(
    'assess_product',
    {
      title: 'Assess SecureSense against a CRA requirement',
      description:
        'Judge whether the SecureSense product (an ESP32-S3 IoT sensor with an AWS backend) meets the EU ' +
        'Cyber Resilience Act requirement a question is about, using only the product\'s fixed documentation. ' +
        'It rewrites the question, retrieves the 5 closest requirements, and has an LLM pick one and give a ' +
        'verdict ("Met", "Partially met", "Not met" or "Not applicable") with a one-sentence rationale and a ' +
        'supporting quote from the evidence. The answer is checked in code: any failed check is listed in ' +
        'flags, and an answer with flags should not be relied on. This tool CALLS THE PAID ANTHROPIC API ' +
        '(two model calls per new question; repeated questions are served from a cache). Use ' +
        'search_requirements or get_requirement instead if you only need requirement text.',
      inputSchema: assessInput,
      outputSchema: assessOutput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    (args) =>
      runTool('assess_product', async () => {
        const { results } = await retrieve(db, args.question, ASSESS_K, { rewrite: true });
        if (results.length === 0) return fail('No requirement embeddings in the database: run `npm run embed` first.');
        const a = await assess(
          args.question,
          results.map((r) => ({ citation: r.citation, body: r.body })),
          await getEvidence(),
        );
        return ok({
          citation: a.citation,
          verdict: a.verdict,
          rationale: a.rationale,
          evidence_file: a.evidence_file,
          evidence_quote: a.evidence_quote,
          flags: a.flags,
        });
      }),
  );

  return server;
}

async function main(): Promise<void> {
  const db = await connect();
  log('connected to the database');
  const server = createServer(db);

  let shuttingDown = false;
  const shutdown = async (reason: string, code: number) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`shutting down (${reason})`);
    try {
      await server.close();
    } catch (err) {
      log(`error closing the MCP server: ${errorMessage(err)}`);
    }
    try {
      await db.end();
      log('database connection closed');
    } catch (err) {
      log(`error closing the database connection: ${errorMessage(err)}`);
    }
    // The embedding runtime can keep the event loop alive; exit explicitly.
    process.exit(code);
  };

  db.on('error', (err) => void shutdown(`database connection lost: ${errorMessage(err)}`, 1));
  process.on('SIGINT', () => void shutdown('SIGINT', 0));
  process.on('SIGTERM', () => void shutdown('SIGTERM', 0));
  // The client closing our stdin means the session is over.
  process.stdin.on('end', () => void shutdown('stdin closed', 0));
  server.server.onclose = () => void shutdown('transport closed', 0);

  await server.connect(new StdioServerTransport());
  log('ready on stdio');
}

process.on('unhandledRejection', (err) => log(`unhandled rejection: ${errorMessage(err)}`));

main().catch((err: unknown) => {
  log(`failed to start: ${errorMessage(err)}`);
  process.exit(1);
});
