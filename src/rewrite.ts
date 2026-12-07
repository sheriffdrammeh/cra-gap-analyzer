// LLM query rewriting: restate a user's question in the vocabulary of the
// CRA essential requirements before it is embedded.
// Rewrites are cached in eval/cache/rewrites.json, keyed by the exact question,
// so repeated runs make no API calls and return the same text.
import 'dotenv/config';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';

export const REWRITE_MODEL_ID = 'claude-haiku-5-5';
const MAX_TOKENS = 150;
const CACHE_PATH = 'eval/cache/rewrites.json';

const SYSTEM_PROMPT = `You rewrite questions about a connected product (hardware, firmware, cloud backend or app) so they can be matched against the essential cybersecurity requirements of the EU Cyber Resilience Act (Regulation (EU) 2024/2847).

Rewrite the user's question into the vocabulary those requirements use:
- Expand acronyms and abbreviations (for example SBOM becomes "software bill of materials", DDoS becomes "distributed denial-of-service attacks", OTA becomes "over-the-air").
- Replace everyday words with the regulatory terms the requirements use (for example "hacked" becomes "unauthorised access", "patches" becomes "security updates", "bugs" becomes "vulnerabilities", "stored on the device" becomes "data at rest").
- Keep the meaning of the original question; do not add topics it does not ask about.

Rules:
- Never name, guess or refer to a specific annex, part, point, paragraph, number or letter of the regulation. Do not write "Annex", "Part", or references such as (1), (2)(e) or (f).
- Reply with exactly one sentence: the rewritten question and nothing else, with no preamble, quotes or explanation.`;

/** Catches a rewrite that names an annex point, which would leak the expected answer. */
const CITATION_PATTERN = /\bannex\b|\bpart\s+(?:[ivx]+|\d+)\b|\(\s*(?:\d+|[a-m])\s*\)/i;

type RewriteCache = Record<string, string>;

let client: Anthropic | undefined;
let cache: RewriteCache | undefined;

function getClient(): Anthropic {
  if (!client) {
    // Checked here so callers that never rewrite do not need a key. The key itself is never logged.
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new Error('ANTHROPIC_API_KEY is not set (expected in .env); it is required for --rewrite');
    }
    client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }
  return client;
}

async function loadCache(): Promise<RewriteCache> {
  if (cache) return cache;
  try {
    cache = JSON.parse(await readFile(CACHE_PATH, 'utf8')) as RewriteCache;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    cache = {};
  }
  return cache;
}

async function saveCache(c: RewriteCache): Promise<void> {
  await mkdir(dirname(CACHE_PATH), { recursive: true });
  const sorted = Object.fromEntries(Object.entries(c).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(CACHE_PATH, `${JSON.stringify(sorted, null, 2)}\n`);
}

async function callModel(question: string): Promise<string> {
  let response: Anthropic.Message;
  try {
    response = await getClient().messages.create({
      model: REWRITE_MODEL_ID,
      max_tokens: MAX_TOKENS,
      // No temperature: the API version this SDK sends rejects sampling parameters.
      // Thinking off so the whole token budget goes to the one-sentence answer.
      thinking: { type: 'disabled' },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: question }],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      throw new Error('Anthropic API rejected ANTHROPIC_API_KEY (authentication failed)');
    }
    if (err instanceof Anthropic.APIError) {
      throw new Error(`Query rewrite failed: Anthropic API error ${err.status ?? ''} ${err.message}`.trim());
    }
    throw err;
  }

  if (response.stop_reason === 'refusal') {
    throw new Error(`Query rewrite refused for question: ${question}`);
  }
  if (response.stop_reason === 'max_tokens') {
    throw new Error(`Query rewrite exceeded ${MAX_TOKENS} tokens for question: ${question}`);
  }
  const text = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) throw new Error(`Query rewrite returned no text for question: ${question}`);
  if (CITATION_PATTERN.test(text)) {
    throw new Error(`Query rewrite names a regulation point, which would leak the answer: "${text}"`);
  }
  return text;
}

/** Rewrite a question into CRA essential-requirement vocabulary (cached by exact question). */
export async function rewriteQuery(question: string): Promise<string> {
  const c = await loadCache();
  const cached = c[question];
  if (cached !== undefined) return cached;

  const rewritten = await callModel(question);
  c[question] = rewritten;
  await saveCache(c);
  return rewritten;
}
