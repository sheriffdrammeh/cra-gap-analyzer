// Assessment evaluation against a question set: requirement accuracy, verdict accuracy,
// a confusion matrix of verdicts and the share of grounded evidence quotes.
// Usage: npm run eval:assess      (golden set, data/golden-set.md)
//        npm run eval:holdout     (held-out set, data/held-out-set.md)
//        tsx src/eval-assess.ts --set <path>
// The assess step sees only the question, the retrieved candidates and the evidence files;
// the set's expected requirement, verdict, rationale and evidence are used only to score.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { ASSESS_MODEL_ID, EVIDENCE_DIR, EVIDENCE_FILES, VERDICTS, assess, loadEvidence } from './assess.js';
import type { AssessmentFlag } from './assess.js';
import { connect } from './db.js';
import { localDate, parseGoldenSet, setName, setPathFromArgs } from './golden-set.js';
import { retrieve } from './retrieve.js';
import { REWRITE_MODEL_ID } from './rewrite.js';

const RESULTS_DIR = 'eval/results';
const K = 5;
const SET_PATH = setPathFromArgs();

interface EvalRow {
  id: string;
  question: string;
  rewrittenQuestion: string;
  candidates: string[];
  expectedRequirement: string;
  acceptable: string[];
  /** Whether any acceptable citation was among the K candidates the model could choose from. */
  expectedInCandidates: boolean;
  expectedVerdict: string | null;
  predictedCitation: string | null;
  predictedVerdict: string | null;
  correctRequirement: boolean;
  correctVerdict: boolean;
  rationale: string | null;
  evidenceFile: string | null;
  evidenceQuote: string | null;
  flags: AssessmentFlag[];
  model: string | null;
  cached: boolean;
}

function printTable(header: string[], cells: string[][]): void {
  const widths = header.map((h, i) => Math.max(h.length, ...cells.map((c) => c[i]!.length)));
  const line = (c: string[]) => c.map((v, i) => v.padEnd(widths[i]!)).join('  ').trimEnd();
  console.log(line(header));
  console.log(line(widths.map((w) => '-'.repeat(w))));
  for (const c of cells) console.log(line(c));
}

function confusionMatrix(rows: EvalRow[]): Record<string, Record<string, number>> {
  const cols = [...VERDICTS, 'none'];
  const matrix: Record<string, Record<string, number>> = {};
  for (const e of VERDICTS) matrix[e] = Object.fromEntries(cols.map((p) => [p, 0]));
  for (const r of rows) {
    if (r.expectedVerdict === null || !matrix[r.expectedVerdict]) continue;
    const p = r.predictedVerdict !== null && (VERDICTS as readonly string[]).includes(r.predictedVerdict) ? r.predictedVerdict : 'none';
    matrix[r.expectedVerdict]![p]! += 1;
  }
  return matrix;
}

async function main(): Promise<void> {
  const entries = parseGoldenSet(await readFile(SET_PATH, 'utf8'));
  if (entries.length === 0) throw new Error(`No questions could be parsed from ${SET_PATH}`);
  const evidence = await loadEvidence();

  const rows: EvalRow[] = [];
  const db = await connect();
  try {
    for (const e of entries) {
      const { query, results } = await retrieve(db, e.question, K, { rewrite: true });
      if (results.length === 0) throw new Error('No embeddings found: run `npm run embed` first');

      // Only the question, the candidates and the evidence reach the model.
      const a = await assess(
        e.question,
        results.map((r) => ({ citation: r.citation, body: r.body })),
        evidence,
      );

      rows.push({
        id: e.id,
        question: e.question,
        rewrittenQuestion: query,
        candidates: results.map((r) => r.citation),
        expectedRequirement: e.expected,
        acceptable: e.acceptable,
        expectedInCandidates: results.some((r) => e.acceptable.includes(r.citation)),
        expectedVerdict: e.expectedVerdict,
        predictedCitation: a.citation,
        predictedVerdict: a.verdict,
        correctRequirement: a.citation !== null && e.acceptable.includes(a.citation),
        correctVerdict: a.verdict !== null && a.verdict === e.expectedVerdict,
        rationale: a.rationale,
        evidenceFile: a.evidence_file,
        evidenceQuote: a.evidence_quote,
        flags: a.flags,
        model: a.model,
        cached: a.cached,
      });
    }
  } finally {
    await db.end();
  }

  const n = rows.length;
  printTable(
    ['id', 'expected verdict', 'predicted verdict', 'correct req', 'flags'],
    rows.map((r) => [
      r.id,
      r.expectedVerdict ?? '-',
      r.predictedVerdict ?? '-',
      r.correctRequirement ? 'yes' : r.expectedInCandidates ? 'no' : 'no (not retrieved)',
      r.flags.join(', ') || '-',
    ]),
  );

  const requirementAccuracy = rows.filter((r) => r.correctRequirement).length / n;
  const verdictAccuracy = rows.filter((r) => r.correctVerdict).length / n;
  const retrievable = rows.filter((r) => r.expectedInCandidates);
  const requirementAccuracyWhenRetrieved =
    retrievable.length === 0 ? null : retrievable.filter((r) => r.correctRequirement).length / retrievable.length;
  const quoted = rows.filter((r) => r.evidenceQuote !== null);
  const grounded = quoted.filter((r) => !r.flags.includes('ungrounded_quote'));
  const groundedQuoteShare = quoted.length === 0 ? null : grounded.length / quoted.length;
  const matrix = confusionMatrix(rows);

  console.log();
  console.log(`Requirement accuracy: ${requirementAccuracy.toFixed(3)} (${rows.filter((r) => r.correctRequirement).length}/${n})`);
  if (requirementAccuracyWhenRetrieved !== null) {
    console.log(
      `  when expected requirement was in the top ${K}: ${requirementAccuracyWhenRetrieved.toFixed(3)} ` +
        `(${retrievable.filter((r) => r.correctRequirement).length}/${retrievable.length})`,
    );
  }
  console.log(`Verdict accuracy:     ${verdictAccuracy.toFixed(3)} (${rows.filter((r) => r.correctVerdict).length}/${n})`);
  console.log(
    `Grounded quotes:      ${groundedQuoteShare === null ? '-' : groundedQuoteShare.toFixed(3)} ` +
      `(${grounded.length}/${quoted.length} answers with a quote; ${n - quoted.length} without)`,
  );

  console.log('\nConfusion matrix (rows: expected verdict, columns: predicted verdict)');
  const cols = [...VERDICTS, 'none'];
  printTable(
    ['expected \\ predicted', ...cols],
    VERDICTS.map((e) => [e, ...cols.map((p) => String(matrix[e]![p]))]),
  );

  console.log(`\nQuestions: ${n} (${SET_PATH}); assessed with ${ASSESS_MODEL_ID}; retrieval top ${K} with rewrite (${REWRITE_MODEL_ID})`);
  const fallbacks = rows.filter((r) => r.model !== null && r.model !== ASSESS_MODEL_ID);
  if (fallbacks.length > 0) console.log(`Answered by a fallback model: ${fallbacks.map((r) => `${r.id} (${r.model})`).join(', ')}`);
  console.log(`From cache: ${rows.filter((r) => r.cached).length}/${n}`);

  const date = localDate();
  const outPath = `${RESULTS_DIR}/assess-${setName(SET_PATH)}-${date}.json`;
  await mkdir(RESULTS_DIR, { recursive: true });
  const report = {
    date,
    runAt: new Date().toISOString(),
    goldenSet: SET_PATH,
    evidence: EVIDENCE_FILES.map((f) => `${EVIDENCE_DIR}/${f}`),
    model: ASSESS_MODEL_ID,
    retrieval: { k: K, rewrite: { model: REWRITE_MODEL_ID } },
    metrics: {
      questions: n,
      requirementAccuracy,
      requirementAccuracyWhenRetrieved,
      verdictAccuracy,
      groundedQuoteShare,
      quotes: quoted.length,
      groundedQuotes: grounded.length,
      confusionMatrix: matrix,
    },
    results: rows,
  };
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nWrote ${outPath}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
