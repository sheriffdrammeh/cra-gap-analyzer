// Semantic search over the requirements, from the command line.
// Usage: npm run search -- "how must vulnerabilities be handled?"
import { connect } from './db.js';
import { searchRequirements } from './retrieve.js';

const TOP_K = 5;
const SNIPPET_LENGTH = 80;

async function main(): Promise<void> {
  const question = process.argv.slice(2).join(' ').trim();
  if (!question) throw new Error('Usage: npm run search -- "your question"');

  const client = await connect();
  try {
    const results = await searchRequirements(client, question, TOP_K);
    if (results.length === 0) throw new Error('No embeddings found: run `npm run embed` first');

    for (const r of results) {
      const snippet = r.body.length > SNIPPET_LENGTH ? `${r.body.slice(0, SNIPPET_LENGTH)}…` : r.body;
      console.log(`${r.similarity.toFixed(3)}  ${r.citation}\n       ${snippet}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
