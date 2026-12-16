import { useId } from 'react';
import type { SearchHit } from '../api';

/** Characters of the requirement text shown in a result card. */
const PREVIEW_LENGTH = 220;

interface Props {
  /** The search that produced these hits, echoed in the heading. */
  query: string;
  /** Best first, as the API returns them. */
  hits: readonly SearchHit[];
  onSelect: (hit: SearchHit) => void;
}

export function ResultList({ query, hits, onSelect }: Props) {
  const headingId = useId();
  const previewIdPrefix = useId();

  if (hits.length === 0) {
    return (
      <p className="status status-empty" role="status">
        No requirements matched “{query}”. Try different words.
      </p>
    );
  }

  return (
    <section className="results" aria-labelledby={headingId}>
      <h2 id={headingId}>Results for “{query}”</h2>
      {/* role="list": Safari drops list semantics from a list styled with list-style: none. */}
      <ol className="result-list" role="list">
        {hits.map((hit, index) => {
          const rank = index + 1;
          const previewId = `${previewIdPrefix}-preview-${rank}`;
          return (
            <li key={`${index}-${hit.citation}`}>
              {/* Explicit name and description: concatenated spans would be read as "Rank1Annex I…". */}
              <button
                type="button"
                className="result"
                onClick={() => onSelect(hit)}
                aria-label={`Rank ${rank}: ${hit.citation}`}
                aria-describedby={previewId}
              >
                <span className="rank">{rank}</span>
                <span className="result-text">
                  <span className="citation">{hit.citation}</span>
                  <span className="preview" id={previewId}>
                    {preview(hit.body)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The text with whitespace collapsed, cut at a word boundary near PREVIEW_LENGTH. */
function preview(body: string): string {
  const text = body.replace(/\s+/g, ' ').trim();
  if (text.length <= PREVIEW_LENGTH) return text;
  const cut = text.slice(0, PREVIEW_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > PREVIEW_LENGTH / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
