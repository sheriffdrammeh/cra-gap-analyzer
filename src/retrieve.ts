// Semantic retrieval over the requirements (exact scan by cosine distance).
import type pg from 'pg';
import { toVectorLiteral } from './db.js';
import { embedQuery } from './embeddings.js';

export interface RetrievedRequirement {
  citation: string;
  body: string;
  /** Cosine similarity, 1 - cosine distance. */
  similarity: number;
}

/** Return the k requirements closest to the question, most similar first. */
export async function searchRequirements(
  client: pg.Client,
  question: string,
  k: number,
): Promise<RetrievedRequirement[]> {
  const vector = toVectorLiteral(await embedQuery(question));
  const { rows } = await client.query<{ citation: string; body: string; distance: number }>(
    `SELECT citation, body, embedding <=> $1::vector AS distance
       FROM requirements
      WHERE embedding IS NOT NULL
      ORDER BY distance
      LIMIT $2`,
    [vector, k],
  );
  return rows.map((r) => ({ citation: r.citation, body: r.body, similarity: 1 - Number(r.distance) }));
}
