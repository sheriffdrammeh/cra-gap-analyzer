// Loading and error banners. All user-facing wording for API failures lives here.
import type { ApiError, ApiErrorKind } from '../api';

export function LoadingMessage({ label }: { label: string }) {
  return (
    <p className="status status-loading" role="status">
      {label}
    </p>
  );
}

/** Failures that may succeed if the user simply tries again. */
const RETRYABLE: ReadonlySet<ApiErrorKind> = new Set(['unreachable', 'rate-limited', 'server']);

export function ErrorMessage({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  return (
    <div className="status status-error" role="alert">
      <p>{errorText(error)}</p>
      {onRetry && RETRYABLE.has(error.kind) && (
        <button type="button" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function errorText(error: ApiError): string {
  switch (error.kind) {
    case 'unreachable':
      return 'The service is unavailable right now. Try again shortly.';
    case 'rate-limited':
      return `Too many requests. Please wait ${waitText(error.retryAfterSeconds)} and try again.`;
    case 'invalid':
      return 'The request was not accepted. Check your search text (1 to 500 characters) and try again.';
    case 'not-found':
      return 'This requirement could not be found.';
    case 'server':
      return 'Something went wrong on the server. Try again later.';
  }
}

/** "about 30 seconds", "about 2 minutes", or "a minute" when the server gave no Retry-After. */
function waitText(seconds: number | undefined): string {
  if (seconds === undefined) return 'a minute';
  if (seconds < 60) return `about ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  const minutes = Math.ceil(seconds / 60);
  return `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}
