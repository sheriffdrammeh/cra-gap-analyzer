// Computes an embedding for every row in `requirements` and stores it in `embedding`.
// Usage: npm run embed   (safe to re-run: it overwrites each row's embedding)
import { connect, toVectorLiteral } from './db.js';
import { embedPassages } from './embeddings.js';

async function main(): Promise<void> {
  const client = await connect();
  try {
    const { rows } = await client.query<{ id: string; citation: string; body: string }>(
      'SELECT id, citation, body FROM requirements ORDER BY id',
    );
    if (rows.length === 0) throw new Error('No requirements found: run `npm run ingest` first');

    const vectors = await embedPassages(rows.map((r) => `${r.citation}: ${r.body}`));

    let updated = 0;
    await client.query('BEGIN');
    try {
      for (const [i, r] of rows.entries()) {
        const res = await client.query(
          'UPDATE requirements SET embedding = $1::vector WHERE id = $2',
          [toVectorLiteral(vectors[i]!), r.id],
        );
        updated += res.rowCount ?? 0;
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    }
    console.log(`Updated ${updated} rows`);
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
