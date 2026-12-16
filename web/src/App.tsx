import { useEffect, useRef, useState } from 'react';
import { ApiError, getRequirement, searchRequirements, type SearchHit } from './api';
import { RequirementDetail, type DetailState } from './components/RequirementDetail';
import { ResultList } from './components/ResultList';
import { SearchForm } from './components/SearchForm';
import { ErrorMessage, LoadingMessage } from './components/StatusMessage';

type SearchState =
  | { status: 'idle' }
  | { status: 'loading'; query: string }
  | { status: 'loaded'; query: string; hits: SearchHit[] }
  | { status: 'error'; query: string; error: ApiError };

// The API is only called from event handlers (search, open a result, retry), never from an
// effect, so each user action sends exactly one request, also under StrictMode in development.
export function App() {
  const [search, setSearch] = useState<SearchState>({ status: 'idle' });
  /** undefined: the search view is shown; otherwise the detail view of one requirement. */
  const [detail, setDetail] = useState<DetailState | undefined>(undefined);
  const searchRequest = useRef<AbortController | null>(null);
  const detailRequest = useRef<AbortController | null>(null);

  // On unmount, cancel whatever is still in flight.
  useEffect(
    () => () => {
      searchRequest.current?.abort();
      detailRequest.current?.abort();
    },
    [],
  );

  function closeDetail() {
    detailRequest.current?.abort();
    detailRequest.current = null;
    setDetail(undefined);
  }

  async function runSearch(query: string) {
    closeDetail();
    searchRequest.current?.abort();
    const controller = new AbortController();
    searchRequest.current = controller;
    setSearch({ status: 'loading', query });
    try {
      const hits = await searchRequirements(query, controller.signal);
      if (!controller.signal.aborted) setSearch({ status: 'loaded', query, hits });
    } catch (err) {
      if (!controller.signal.aborted) setSearch({ status: 'error', query, error: toApiError(err) });
    }
  }

  async function openDetail(citation: string) {
    detailRequest.current?.abort();
    const controller = new AbortController();
    detailRequest.current = controller;
    setDetail({ status: 'loading', citation });
    try {
      const requirement = await getRequirement(citation, controller.signal);
      if (!controller.signal.aborted) setDetail({ status: 'loaded', citation, requirement });
    } catch (err) {
      if (!controller.signal.aborted) setDetail({ status: 'error', citation, error: toApiError(err) });
    }
  }

  function retrySearch() {
    if (search.status === 'error') void runSearch(search.query);
  }

  return (
    <main className="app">
      <header className="app-header">
        <h1>CRA requirements</h1>
        <p>
          Search and read the essential cybersecurity requirements of the Cyber Resilience Act (Regulation (EU)
          2024/2847, Annex I).
        </p>
      </header>

      <SearchForm busy={search.status === 'loading'} onSearch={(query) => void runSearch(query)} />

      {detail ? (
        <RequirementDetail detail={detail} onBack={closeDetail} onRetry={() => void openDetail(detail.citation)} />
      ) : (
        <SearchView search={search} onSelect={(hit) => void openDetail(hit.citation)} onRetry={retrySearch} />
      )}
    </main>
  );
}

function SearchView({
  search,
  onSelect,
  onRetry,
}: {
  search: SearchState;
  onSelect: (hit: SearchHit) => void;
  onRetry: () => void;
}) {
  switch (search.status) {
    case 'idle':
      return null;
    case 'loading':
      return <LoadingMessage label="Searching for matching requirements…" />;
    case 'error':
      return <ErrorMessage error={search.error} onRetry={onRetry} />;
    case 'loaded':
      return <ResultList query={search.query} hits={search.hits} onSelect={onSelect} />;
  }
}

/** api.ts only throws ApiError (or AbortError, filtered out above); anything else is a bug: show it as a server error. */
function toApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : new ApiError('server', err instanceof Error ? err.message : String(err));
}
