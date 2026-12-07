// Semantic retrieval over the requirements (exact scan by cosine distance),
// optionally re-ranked by a cross-encoder.
import type pg from 'pg';
import { toVectorLiteral } from './db.js';
import { embedQuery } from './embeddings.js';
import { rerank } from './rerank.js';

/** How many candidates to fetch by embedding similarity before re-ranking. */
export const RERANK_CANDIDATES = 10;

export interface RetrievedRequirement {
  citation: string;
  body: string;
  /** Cosine similarity, 1 - cosine distance. */
  similarity: number;
  /** Cross-encoder relevance between 0 and 1; set only when re-ranking. */
  rerankScore?: number;
}

export interface SearchOptions {
  /** Fetch the top RERANK_CANDIDATES by similarity, re-rank them and keep the top k. */
  rerank?: boolean;
}

async function nearest(client: pg.Client, question: string, limit: number): Promise<RetrievedRequirement[]> {
  const vector = toVectorLiteral(await embedQuery(question));
  const { rows } = await client.query<{ citation: string; body: string; distance: number }>(
    `SELECT citation, body, embedding <=> $1::vector AS distance
       FROM requirements
      WHERE embedding IS NOT NULL
      ORDER BY distance
      LIMIT $2`,
    [vector, limit],
  );
  return rows.map((r) => ({ citation: r.citation, body: r.body, similarity: 1 - Number(r.distance) }));
}

/**
 * Return the k requirements most relevant to the question, best first: by embedding
 * similarity, or with { rerank: true } by cross-encoder score over the similarity top 10.
 */
export async function searchRequirements(
  client: pg.Client,
  question: string,
  k: number,
  options: SearchOptions = {},
): Promise<RetrievedRequirement[]> {
  if (!options.rerank) return nearest(client, question, k);

  const candidates = await nearest(client, question, Math.max(RERANK_CANDIDATES, k));
  const reranked = await rerank(question, candidates);
  return reranked.slice(0, k);
}
