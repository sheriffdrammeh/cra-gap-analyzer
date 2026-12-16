// Unit tests for api.ts that App-level tests cannot cover: App ignores every error once its
// request is aborted, so only a direct call shows what api.ts itself throws.
import { describe, expect, it, vi } from 'vitest';
import { ApiError, getRequirement } from './api';

/** A fetch that resolves with a 200 response whose body parsing is the given json(). */
function stubFetchWithJson(json: () => Promise<unknown>) {
  const response = { ok: true, status: 200, headers: new Headers(), json } as unknown as Response;
  vi.stubGlobal('fetch', vi.fn(async () => response));
}

describe('getJson when reading the response body fails', () => {
  it('rethrows the AbortError when the request was aborted while the body was read', async () => {
    const controller = new AbortController();
    const abortError = new DOMException('The operation was aborted.', 'AbortError');
    // The headers have arrived; the user aborts (e.g. clicks Back) before the body is read.
    stubFetchWithJson(() => {
      controller.abort();
      return Promise.reject(abortError);
    });

    await expect(getRequirement('Annex I, Part I (1)', controller.signal)).rejects.toBe(abortError);
  });

  it('reports a server error when the body is not JSON and nothing was aborted', async () => {
    stubFetchWithJson(() => Promise.reject(new SyntaxError('Unexpected token < in JSON')));

    const error: unknown = await getRequirement('Annex I, Part I (1)').catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).kind).toBe('server');
  });
});
