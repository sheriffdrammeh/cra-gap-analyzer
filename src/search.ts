// Semantic search over the requirements, from the command line.
// Usage: npm run search -- "how must vulnerabilities be handled?"
//        npm run search -- --rerank "how must vulnerabilities be handled?"
import { connect } from './db.js';
import { searchRequirements } from './retrieve.js';

const TOP_K = 5;
const SNIPPET_LENGTH = 80;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const useRerank = args.includes('--rerank');
  const question = args.filter((a) => a !== '--rerank').join(' ').trim();
  if (!question) throw new Error('Usage: npm run search -- [--rerank] "your question"');

  const client = await connect();
  try {
    const results = await searchRequirements(client, question, TOP_K, { rerank: useRerank });
    if (results.length === 0) throw new Error('No embeddings found: run `npm run embed` first');

    for (const r of results) {
      const snippet = r.body.length > SNIPPET_LENGTH ? `${r.body.slice(0, SNIPPET_LENGTH)}…` : r.body;
      const scores =
        r.rerankScore === undefined
          ? r.similarity.toFixed(3)
          : `rerank ${r.rerankScore.toFixed(3)}  sim ${r.similarity.toFixed(3)}`;
      console.log(`${scores}  ${r.citation}\n       ${snippet}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
