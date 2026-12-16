import { useId, useState, type FormEvent } from 'react';

/** Same limit as the API (q: 1 to 500 characters after trimming). */
export const MAX_QUERY_LENGTH = 500;

interface Props {
  /** True while a search is running: the button is disabled so one click sends one request. */
  busy: boolean;
  onSearch: (query: string) => void;
}

export function SearchForm({ busy, onSearch }: Props) {
  const [text, setText] = useState('');
  const inputId = useId();
  const hintId = useId();
  const query = text.trim();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (query && !busy) onSearch(query);
  }

  return (
    <form className="search-form" role="search" onSubmit={handleSubmit}>
      <label htmlFor={inputId}>Search CRA requirements</label>
      <div className="search-row">
        <input
          id={inputId}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={MAX_QUERY_LENGTH}
          placeholder="e.g. security updates for connected devices"
          autoComplete="off"
          aria-describedby={hintId}
        />
        <button type="submit" disabled={!query || busy}>
          {busy ? 'Searching…' : 'Search'}
        </button>
      </div>
      <p id={hintId} className="hint">
        Describe what you are looking for in plain words. Results are the closest matches by meaning, best first.
      </p>
    </form>
  );
}
