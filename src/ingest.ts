// Loads CRA Annex I (data/cra-annex-i.md) into the `requirements` table.
// Usage: npm run ingest
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const ANNEX_PATH = new URL('../data/cra-annex-i.md', import.meta.url);
const SCHEMA_PATH = new URL('../db/schema.sql', import.meta.url);
const SOURCE = 'Regulation (EU) 2024/2847';
const EXPECTED_TOTAL = 22;

type Part = 'I' | 'II';

interface Requirement {
  id: string;
  part: Part;
  point: string;
  letter: string | null;
  citation: string;
  body: string;
}

const PART_RE = /^Part (I|II)\b/;
const MARKER_RE = /^\((\d+|[a-z])\)$/;

export function parseAnnex(text: string): Requirement[] {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd());
  const items: Requirement[] = [];
  let part: Part | null = null;
  let point: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();

    const partMatch = PART_RE.exec(line);
    if (partMatch) {
      part = partMatch[1] as Part;
      point = null;
      continue;
    }

    const marker = MARKER_RE.exec(line);
    if (!marker) continue;

    const where = `line ${i + 1}`;
    if (!part) throw new Error(`Marker ${line} at ${where} appears before any "Part" heading`);

    const body = lines[i + 1]?.trim() ?? '';
    if (!body || MARKER_RE.test(body) || PART_RE.test(body)) {
      throw new Error(`Marker ${line} at ${where} is not followed by requirement text`);
    }
    i++; // consume the body line

    const value = marker[1]!;
    const isLetter = /^[a-z]$/.test(value);
    if (isLetter && !point) throw new Error(`Sub-point ${line} at ${where} has no preceding point`);
    if (!isLetter) point = value;

    const letter = isLetter ? value : null;
    items.push({
      id: [part, point, letter].filter(Boolean).join('-'),
      part,
      point: point!,
      letter,
      citation: `Annex I, Part ${part} (${point})${letter ? `(${letter})` : ''}`,
      body,
    });
  }

  // A point that has sub-points (e.g. Part I (2)) is only a lead-in: drop it as its own row.
  const hasSubPoints = new Set(
    items.filter((r) => r.letter).map((r) => `${r.part}-${r.point}`),
  );
  const rows = items.filter((r) => r.letter || !hasSubPoints.has(r.id));

  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.id)) throw new Error(`Duplicate requirement id ${r.id}`);
    seen.add(r.id);
  }
  return rows;
}

async function main(): Promise<void> {
  const password = process.env.POSTGRES_PASSWORD;
  if (!password) throw new Error('POSTGRES_PASSWORD is not set (expected in .env)');

  const rows = parseAnnex(await readFile(ANNEX_PATH, 'utf8'));
  const schema = await readFile(SCHEMA_PATH, 'utf8');

  const client = new pg.Client({
    host: '127.0.0.1',
    port: 5432,
    user: 'cra',
    database: 'cra',
    password,
  });
  await client.connect();

  try {
    await client.query('BEGIN');
    await client.query(schema); // idempotent: CREATE ... IF NOT EXISTS
    for (const r of rows) {
      await client.query(
        `INSERT INTO requirements (id, part, point, letter, citation, body, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET
           part = EXCLUDED.part,
           point = EXCLUDED.point,
           letter = EXCLUDED.letter,
           citation = EXCLUDED.citation,
           body = EXCLUDED.body,
           source = EXCLUDED.source`,
        [r.id, r.part, r.point, r.letter, r.citation, r.body, SOURCE],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  }

  try {
    const { rows: counts } = await client.query<{ part: string; n: number }>(
      `SELECT part, count(*)::int AS n FROM requirements GROUP BY part ORDER BY part`,
    );
    let total = 0;
    for (const { part, n } of counts) {
      console.log(`Part ${part}: ${n} rows`);
      total += n;
    }
    console.log(`Total: ${total} rows (upserted ${rows.length} from ${ANNEX_PATH.pathname.split('/').pop()})`);
    if (total !== EXPECTED_TOTAL) {
      throw new Error(`Expected ${EXPECTED_TOTAL} rows in total, found ${total}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
