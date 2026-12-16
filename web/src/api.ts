// The only module that calls the API. It uses two public, read-only routes, GET /api/search and
// GET /api/requirement, and never sends tokens, auth headers or cookies.

/** Results per search: the API default, and what the retrieval eval measured. */
export const SEARCH_K = 5;

/** One search result. The API's similarity score is deliberately dropped: the UI shows rank only. */
export interface SearchHit {
  citation: string;
  body: string;
}

export interface Requirement {
  citation: string;
  body: string;
  source: string;
}

/**
 * Why a request failed:
 * - unreachable:  no response at all (offline, API down), or a gateway status 502/503/504.
 *                 The Vite dev proxy answers 502 when the API is not running.
 * - rate-limited: 429, too many requests from this address.
 * - invalid:      400, the API rejected the input.
 * - not-found:    404.
 * - server:       any other status, or a response that is not the expected JSON.
 */
export type ApiErrorKind = 'unreachable' | 'rate-limited' | 'invalid' | 'not-found' | 'server';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  /** For rate-limited: seconds to wait, from the Retry-After header, when the server sent one. */
  readonly retryAfterSeconds: number | undefined;

  constructor(kind: ApiErrorKind, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Search requirements by meaning. Returns the best SEARCH_K matches, best first. */
export async function searchRequirements(query: string, signal?: AbortSignal): Promise<SearchHit[]> {
  const params = new URLSearchParams({ q: query, k: String(SEARCH_K) });
  const data = await getJson(`/api/search?${params}`, signal);
  const results = isRecord(data) ? data.results : undefined;
  if (!Array.isArray(results)) throw unexpected('search');
  return results.map((r: unknown) => {
    if (!isRecord(r) || typeof r.citation !== 'string' || typeof r.body !== 'string') throw unexpected('search');
    return { citation: r.citation, body: r.body };
  });
}

/** One requirement by its exact citation, e.g. "Annex I, Part I (2)(e)". */
export async function getRequirement(citation: string, signal?: AbortSignal): Promise<Requirement> {
  const params = new URLSearchParams({ citation });
  const data = await getJson(`/api/requirement?${params}`, signal);
  if (
    !isRecord(data) ||
    typeof data.citation !== 'string' ||
    typeof data.body !== 'string' ||
    typeof data.source !== 'string'
  ) {
    throw unexpected('requirement');
  }
  return { citation: data.citation, body: data.body, source: data.source };
}

/**
 * GET a same-origin JSON resource and map every failure to an ApiError.
 * An aborted request rethrows the original AbortError, so callers can ignore it.
 */
async function getJson(path: string, signal: AbortSignal | undefined): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      signal: signal ?? null,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError('unreachable', `request to ${path} failed`);
  }

  if (response.ok) {
    try {
      return await response.json();
    } catch (err) {
      // Aborting while the body is read also rejects here; that is not a server error.
      if (signal?.aborted) throw err;
      throw new ApiError('server', `response from ${path} is not JSON`);
    }
  }

  switch (response.status) {
    case 400:
      throw new ApiError('invalid', 'the API rejected the input');
    case 404:
      throw new ApiError('not-found', 'not found');
    case 429:
      throw new ApiError('rate-limited', 'too many requests', parseRetryAfter(response.headers.get('retry-after')));
    case 502:
    case 503:
    case 504:
      throw new ApiError('unreachable', `gateway status ${response.status}`);
    default:
      throw new ApiError('server', `status ${response.status}`);
  }
}

/** Retry-After as whole seconds; undefined when missing or not a plain positive number. */
function parseRetryAfter(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value.trim())) return undefined;
  const seconds = Number(value.trim());
  return seconds > 0 ? seconds : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unexpected(what: string): ApiError {
  return new ApiError('server', `unexpected ${what} response`);
}
