// Lookup of one requirement by its exact citation (parameterised; shared by the MCP and HTTP servers).
import type { Queryable } from './retrieve.js';

export interface Requirement {
  citation: string;
  body: string;
  source: string;
}

/** The requirement with exactly this citation, e.g. "Annex I, Part I (2)(e)", or undefined. */
export async function getRequirement(db: Queryable, citation: string): Promise<Requirement | undefined> {
  const { rows } = await db.query<Requirement>(
    'SELECT citation, body, source FROM requirements WHERE citation = $1',
    [citation],
  );
  return rows[0];
}
