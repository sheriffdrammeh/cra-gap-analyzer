import { useEffect, useId, useRef } from 'react';
import type { ApiError, Requirement } from '../api';
import { ErrorMessage, LoadingMessage } from './StatusMessage';

/** The detail view's data. The citation is known from the clicked result before the request ends. */
export type DetailState =
  | { status: 'loading'; citation: string }
  | { status: 'loaded'; citation: string; requirement: Requirement }
  | { status: 'error'; citation: string; error: ApiError };

interface Props {
  detail: DetailState;
  onBack: () => void;
  onRetry: () => void;
}

export function RequirementDetail({ detail, onBack, onRetry }: Props) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Move focus to the heading when the view opens, so keyboard and screen-reader users start here.
  // This effect only focuses; it never calls the API.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <article className="detail" aria-labelledby={headingId}>
      <button type="button" className="back" onClick={onBack}>
        ← Back to results
      </button>
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        {detail.citation}
      </h2>

      {detail.status === 'loading' && <LoadingMessage label="Loading requirement…" />}
      {detail.status === 'error' && <ErrorMessage error={detail.error} onRetry={onRetry} />}
      {detail.status === 'loaded' && (
        <>
          <p className="requirement-body">{detail.requirement.body}</p>
          <p className="source">Source: {detail.requirement.source}</p>
        </>
      )}
    </article>
  );
}
