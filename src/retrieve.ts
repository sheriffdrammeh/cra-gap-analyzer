// Semantic retrieval over the requirements (exact scan by cosine distance),
// optionally with the question rewritten by an LLM first and/or re-ranked by a cross-encoder.
import type pg from 'pg';
import { toVectorLiteral } from './db.js';
import { embedQuery } from './embeddings.js';
import { rerank } from './rerank.js';
import { rewriteQuery } from './rewrite.js';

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
  /** Rewrite the question into CRA vocabulary with an LLM before embedding (and re-ranking). */
  rewrite?: boolean;
}

export interface SearchResult {
  /** The text actually embedded and re-ranked: the rewrite, or the question itself. */
  query: string;
  results: RetrievedRequirement[];
}

/** A single client or a pool: anything that can run a parameterised query. */
export type Queryable = pg.Client | pg.Pool;

async function nearest(client: Queryable, question: string, limit: number): Promise<RetrievedRequirement[]> {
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
 * Return the k requirements most relevant to the question, best first, with the query used.
 * With { rewrite: true } the question is first rewritten into CRA vocabulary; the rewrite is
 * then used for both embedding and re-ranking. With { rerank: true } the similarity top 10
 * is re-ordered by cross-encoder score.
 */
export async function retrieve(
  client: Queryable,
  question: string,
  k: number,
  options: SearchOptions = {},
): Promise<SearchResult> {
  const query = options.rewrite ? await rewriteQuery(question) : question;
  if (!options.rerank) return { query, results: await nearest(client, query, k) };

  const candidates = await nearest(client, query, Math.max(RERANK_CANDIDATES, k));
  const reranked = await rerank(query, candidates);
  return { query, results: reranked.slice(0, k) };
}

/** Like retrieve(), returning only the requirements. */
export async function searchRequirements(
  client: Queryable,
  question: string,
  k: number,
  options: SearchOptions = {},
): Promise<RetrievedRequirement[]> {
  return (await retrieve(client, question, k, options)).results;
}
