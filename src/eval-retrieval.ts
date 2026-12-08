// Retrieval evaluation against a question set: Hit@1, Hit@5 and MRR.
// Usage: npm run eval             (embedding similarity only)
//        npm run eval:rerank      (similarity top 10, re-ranked by a cross-encoder)
//        npm run eval:rewrite     (question rewritten by an LLM before embedding; add --rerank to combine)
// --set <path> evaluates another question set (default data/golden-set.md), e.g.
//        npm run eval -- --set data/held-out-set.md
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { connect } from './db.js';
import { localDate, parseGoldenSet, setName, setPathFromArgs } from './golden-set.js';
import { RERANK_CANDIDATES, retrieve } from './retrieve.js';
import { RERANK_MODEL_ID } from './rerank.js';
import { REWRITE_MODEL_ID } from './rewrite.js';

const RESULTS_DIR = 'eval/results';
const K = 5;
const USE_RERANK = process.argv.slice(2).includes('--rerank');
const USE_REWRITE = process.argv.slice(2).includes('--rewrite');
const SET_PATH = setPathFromArgs();

interface EvalRow {
  id: string;
  question: string;
  /** The LLM rewrite that was embedded; null when not rewriting. */
  rewrittenQuestion: string | null;
  expected: string;
  acceptable: string[];
  /** 1-based rank of the first correct citation, or null if not in the top K. */
  rank: number | null;
  topSimilarity: number | null;
  /** Rerank score of the top result; null when not re-ranking. */
  topRerankScore: number | null;
  topResult: string | null;
  retrieved: { citation: string; similarity: number; rerankScore?: number }[];
}

function printTable(rows: EvalRow[]): void {
  const header = ['id', 'rank', 'top sim', ...(USE_RERANK ? ['top rerank'] : []), 'expected', 'top result'];
  const cells = rows.map((r) => [
    r.id,
    r.rank === null ? '-' : String(r.rank),
    r.topSimilarity === null ? '-' : r.topSimilarity.toFixed(3),
    ...(USE_RERANK ? [r.topRerankScore === null ? '-' : r.topRerankScore.toFixed(3)] : []),
    r.expected,
    r.topResult ?? '-',
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...cells.map((c) => c[i]!.length)));
  const line = (c: string[]) => c.map((v, i) => v.padEnd(widths[i]!)).join('  ').trimEnd();
  console.log(line(header));
  console.log(line(widths.map((w) => '-'.repeat(w))));
  cells.forEach((c, i) => {
    console.log(line(c));
    const rewritten = rows[i]!.rewrittenQuestion;
    if (rewritten !== null) console.log(`${' '.repeat(widths[0]! + 2)}↳ ${rewritten}`);
  });
}

async function main(): Promise<void> {
  const entries = parseGoldenSet(await readFile(SET_PATH, 'utf8'));
  if (entries.length === 0) throw new Error(`No questions could be parsed from ${SET_PATH}`);

  const rows: EvalRow[] = [];
  const client = await connect();
  try {
    for (const e of entries) {
      const { query, results } = await retrieve(client, e.question, K, { rerank: USE_RERANK, rewrite: USE_REWRITE });
      if (results.length === 0) throw new Error('No embeddings found: run `npm run embed` first');
      const index = results.findIndex((r) => e.acceptable.includes(r.citation));
      rows.push({
        id: e.id,
        question: e.question,
        rewrittenQuestion: USE_REWRITE ? query : null,
        expected: e.expected,
        acceptable: e.acceptable,
        rank: index === -1 ? null : index + 1,
        topSimilarity: results[0]?.similarity ?? null,
        topRerankScore: results[0]?.rerankScore ?? null,
        topResult: results[0]?.citation ?? null,
        retrieved: results.map((r) =>
          r.rerankScore === undefined
            ? { citation: r.citation, similarity: r.similarity }
            : { citation: r.citation, similarity: r.similarity, rerankScore: r.rerankScore },
        ),
      });
    }
  } finally {
    await client.end();
  }

  const n = rows.length;
  const hitAt1 = rows.filter((r) => r.rank === 1).length / n;
  const hitAt5 = rows.filter((r) => r.rank !== null && r.rank <= 5).length / n;
  const mrr = rows.reduce((sum, r) => sum + (r.rank === null ? 0 : 1 / r.rank), 0) / n;

  printTable(rows);
  console.log();
  console.log(`Hit@1: ${hitAt1.toFixed(3)}`);
  console.log(`Hit@5: ${hitAt5.toFixed(3)}`);
  console.log(`MRR:   ${mrr.toFixed(3)}`);
  console.log(`Questions: ${n} (${SET_PATH})`);
  if (USE_REWRITE) console.log(`Rewritten: questions rewritten with ${REWRITE_MODEL_ID} before embedding`);
  if (USE_RERANK) console.log(`Re-ranked: top ${RERANK_CANDIDATES} by similarity with ${RERANK_MODEL_ID}`);

  const date = localDate();
  const outPath = `${RESULTS_DIR}/retrieval${USE_REWRITE ? '-rewrite' : ''}${USE_RERANK ? '-rerank' : ''}-${setName(SET_PATH)}-${date}.json`;
  await mkdir(RESULTS_DIR, { recursive: true });
  const report = {
    date,
    runAt: new Date().toISOString(),
    goldenSet: SET_PATH,
    k: K,
    rewrite: USE_REWRITE ? { model: REWRITE_MODEL_ID } : null,
    rerank: USE_RERANK ? { model: RERANK_MODEL_ID, candidates: RERANK_CANDIDATES } : null,
    metrics: { hitAt1, hitAt5, mrr, questions: n },
    results: rows,
  };
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nWrote ${outPath}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
