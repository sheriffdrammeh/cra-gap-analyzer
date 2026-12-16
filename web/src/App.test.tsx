// App-level tests: what a user sees for each API outcome. fetch is stubbed in every test, so no
// request ever reaches the network; vite.config.ts restores the real global after each test.
import { act, render, screen } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';

type FetchArgs = [input: RequestInfo | URL, init?: RequestInit];

const HITS = [
  { citation: 'Annex I, Part I (2)(c)', similarity: 0.82, body: 'ensure that vulnerabilities can be addressed through security updates' },
  { citation: 'Annex I, Part II (8)', similarity: 0.74, body: 'ensure that security updates are disseminated without delay' },
  { citation: 'Annex I, Part I (2)(a)', similarity: 0.7, body: 'be made available on the market without known exploitable vulnerabilities' },
];

const REQUIREMENT = {
  citation: 'Annex I, Part I (2)(c)',
  body: 'ensure that vulnerabilities can be addressed through security updates, including automatic security updates',
  source: 'Regulation (EU) 2024/2847',
};

/** Replace fetch with a handler that sees the parsed URL; returns the mock to inspect calls. */
function stubApi(handler: (url: URL, init?: RequestInit) => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (...[input, init]: FetchArgs) => handler(new URL(String(input), 'http://localhost'), init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

/** Search answers with HITS; /api/requirement with the given response. */
function searchThen(requirement: () => Response | Promise<Response>) {
  return (url: URL) => (url.pathname === '/api/search' ? jsonResponse({ results: HITS }) : requirement());
}

function setup() {
  render(<App />);
  return userEvent.setup();
}

async function searchFor(user: UserEvent, text: string) {
  await user.type(screen.getByRole('searchbox', { name: 'Search CRA requirements' }), text);
  await user.click(screen.getByRole('button', { name: 'Search' }));
}

function calledUrl(fetchMock: ReturnType<typeof stubApi>, call: number): URL {
  const [input] = fetchMock.mock.calls[call] ?? [];
  return new URL(String(input), 'http://localhost');
}

describe('search', () => {
  it('shows the results ranked 1, 2, 3, best first, without any score', async () => {
    const fetchMock = stubApi(() => jsonResponse({ results: HITS }));
    const user = setup();

    await searchFor(user, 'security updates');

    const results = await screen.findAllByRole('button', { name: /^Rank / });
    expect(results).toHaveLength(HITS.length);
    results.forEach((result, i) => {
      expect(result).toHaveAccessibleName(`Rank ${i + 1}: ${HITS[i]!.citation}`);
      expect(result).toHaveAccessibleDescription(HITS[i]!.body);
    });
    expect(screen.queryByText(/0\.82|82\s?%/)).not.toBeInTheDocument();

    // One public, read-only request: k=5, no credentials, no auth header.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = calledUrl(fetchMock, 0);
    expect(url.pathname).toBe('/api/search');
    expect(url.searchParams.get('q')).toBe('security updates');
    expect(url.searchParams.get('k')).toBe('5');
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.method).toBe('GET');
    expect(init?.credentials).toBe('omit');
    expect(new Headers(init?.headers).has('authorization')).toBe(false);
  });

  it('while a search is loading, the button is disabled and Enter sends no second request', async () => {
    const fetchMock = stubApi(() => new Promise<Response>(() => {})); // never resolves
    const user = setup();

    await searchFor(user, 'security updates');

    expect(await screen.findByText('Searching for matching requirements…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Searching…' })).toBeDisabled();
    await user.type(screen.getByRole('searchbox', { name: 'Search CRA requirements' }), '{Enter}');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // Defensive only: today's API answers an empty database with an error, never with results: [].
  it('shows the empty state when the API returns no results', async () => {
    stubApi(() => jsonResponse({ results: [] }));
    const user = setup();

    await searchFor(user, 'nothing like this');

    expect(await screen.findByText('No requirements matched “nothing like this”. Try different words.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['the network request fails', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the dev proxy answers 502 (API not running)', () => new Response('', { status: 502 })],
  ])('shows "service unavailable" when %s', async (_case, respond) => {
    stubApi(respond);
    const user = setup();

    await searchFor(user, 'security updates');

    expect(await screen.findByRole('alert')).toHaveTextContent('The service is unavailable right now. Try again shortly.');
  });

  it('shows a server error for a 500', async () => {
    stubApi(() => jsonResponse({ error: 'Internal server error' }, 500));
    const user = setup();

    await searchFor(user, 'security updates');

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on the server. Try again later.');
  });

  it('on 429 says to wait and retry, and Retry sends one new request', async () => {
    let calls = 0;
    const fetchMock = stubApi(() =>
      ++calls === 1
        ? jsonResponse({ error: 'Rate limit exceeded, retry in 30 seconds' }, 429, { 'retry-after': '30' })
        : jsonResponse({ results: HITS }),
    );
    const user = setup();

    await searchFor(user, 'security updates');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many requests. Please wait about 30 seconds and try again.',
    );
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findAllByRole('button', { name: /^Rank / })).toHaveLength(HITS.length);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(calledUrl(fetchMock, 1).searchParams.get('q')).toBe('security updates');
  });

  it('on 429 without Retry-After says to wait a minute', async () => {
    stubApi(() => jsonResponse({ error: 'Rate limit exceeded' }, 429));
    const user = setup();

    await searchFor(user, 'security updates');

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests. Please wait a minute and try again.');
  });
});

describe('requirement detail', () => {
  async function openFirstResult(user: UserEvent) {
    await searchFor(user, 'security updates');
    await user.click((await screen.findAllByRole('button', { name: /^Rank / }))[0]!);
  }

  it('shows the full text and source, and Back returns to the results without a new search', async () => {
    const fetchMock = stubApi(searchThen(() => jsonResponse(REQUIREMENT)));
    const user = setup();

    await openFirstResult(user);

    expect(await screen.findByText(REQUIREMENT.body)).toBeInTheDocument();
    expect(screen.getByText('Source: Regulation (EU) 2024/2847')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: REQUIREMENT.citation })).toHaveFocus();
    const url = calledUrl(fetchMock, 1);
    expect(url.pathname).toBe('/api/requirement');
    expect(url.searchParams.get('citation')).toBe('Annex I, Part I (2)(c)');

    await user.click(screen.getByRole('button', { name: /Back to results/ }));

    expect(screen.getByRole('heading', { name: 'Results for “security updates”' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('on 404 says the requirement was not found, with no Retry button', async () => {
    stubApi(searchThen(() => jsonResponse({ error: 'Requirement not found' }, 404)));
    const user = setup();

    await openFirstResult(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('This requirement could not be found.');
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Annex I, Part I (2)(c)' })).toBeInTheDocument();
  });

  it('shows no error when Back aborts the request while its body is still being read', async () => {
    let bodyRead: Promise<unknown> | undefined;
    stubApi((url, init) => {
      if (url.pathname === '/api/search') return jsonResponse({ results: HITS });
      // The headers have arrived; the body only settles when the request is aborted.
      const json = () =>
        (bodyRead = new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError')),
          );
        }));
      return { ok: true, status: 200, headers: new Headers(), json } as unknown as Response;
    });
    const user = setup();

    await openFirstResult(user);
    expect(await screen.findByText('Loading requirement…')).toBeInTheDocument();
    await vi.waitFor(() => expect(bodyRead).toBeDefined());

    await user.click(screen.getByRole('button', { name: /Back to results/ }));

    await expect(bodyRead).rejects.toThrow('aborted'); // Back really aborted the request
    await act(() => new Promise((resolve) => setTimeout(resolve, 0))); // let App handle the rejection
    expect(screen.getByRole('heading', { name: 'Results for “security updates”' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
