// Cross-encoder re-ranking with BGE reranker base, via transformers.js.
// The tokenizer and model are downloaded on first use and cached; they are loaded once per process.
import {
  AutoModelForSequenceClassification,
  AutoTokenizer,
  type PreTrainedModel,
  type PreTrainedTokenizer,
} from '@huggingface/transformers';

export const RERANK_MODEL_ID = 'Xenova/bge-reranker-base';

interface Reranker {
  tokenizer: PreTrainedTokenizer;
  model: PreTrainedModel;
}

let rerankerPromise: Promise<Reranker> | null = null;

function getReranker(): Promise<Reranker> {
  rerankerPromise ??= Promise.all([
    AutoTokenizer.from_pretrained(RERANK_MODEL_ID),
    AutoModelForSequenceClassification.from_pretrained(RERANK_MODEL_ID),
  ]).then(([tokenizer, model]) => ({ tokenizer, model }));
  return rerankerPromise;
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export interface RerankCandidate {
  citation: string;
  body: string;
}

/**
 * Score each (question, "<citation>: <body>") pair with the cross-encoder and return the
 * candidates sorted by score, highest first. The score is sigmoid(logit), between 0 and 1.
 */
export async function rerank<T extends RerankCandidate>(
  question: string,
  candidates: T[],
): Promise<(T & { rerankScore: number })[]> {
  if (candidates.length === 0) return [];
  const { tokenizer, model } = await getReranker();

  const inputs = tokenizer(
    candidates.map(() => question),
    {
      text_pair: candidates.map((c) => `${c.citation}: ${c.body}`),
      padding: true,
      truncation: true,
    },
  );
  const { logits } = await model(inputs);
  const scores = (logits.tolist() as number[][]).map((row) => sigmoid(row[0]!));
  if (scores.length !== candidates.length) {
    throw new Error(`Expected ${candidates.length} rerank scores, got ${scores.length}`);
  }

  return candidates
    .map((c, i) => ({ ...c, rerankScore: scores[i]! }))
    .sort((a, b) => b.rerankScore - a.rerankScore);
}
