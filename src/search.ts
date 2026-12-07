// Semantic search over the requirements (exact scan by cosine distance).
// Usage: npm run search -- "how must vulnerabilities be handled?"
import { connect, toVectorLiteral } from './db.js';
import { embedQuery } from './embeddings.js';

const TOP_K = 5;
const SNIPPET_LENGTH = 80;

async function main(): Promise<void> {
  const question = process.argv.slice(2).join(' ').trim();
  if (!question) throw new Error('Usage: npm run search -- "your question"');

  const vector = toVectorLiteral(await embedQuery(question));

  const client = await connect();
  try {
    const { rows } = await client.query<{ citation: string; body: string; distance: number }>(
      `SELECT citation, body, embedding <=> $1::vector AS distance
         FROM requirements
        WHERE embedding IS NOT NULL
        ORDER BY distance
        LIMIT $2`,
      [vector, TOP_K],
    );
    if (rows.length === 0) throw new Error('No embeddings found: run `npm run embed` first');

    for (const r of rows) {
      const similarity = (1 - Number(r.distance)).toFixed(3);
      const snippet = r.body.length > SNIPPET_LENGTH ? `${r.body.slice(0, SNIPPET_LENGTH)}…` : r.body;
      console.log(`${similarity}  ${r.citation}\n       ${snippet}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
