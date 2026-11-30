import { Button } from '../ui/button';
import { Callout } from '../ui/callout';

export interface ErrorBannerProps {
  title?: string;
  message: string;
  correlationId?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

/**
 * Page-level or section-level error banner displaying a safe user-facing message
 * and an optional correlation ID for support traceability.
 */
export function ErrorBanner({
  title = 'Something went wrong',
  message,
  correlationId,
  onRetry,
  retryLabel = 'Try again',
  className = '',
}: ErrorBannerProps) {
  return (
    <Callout
      variant="danger"
      role="alert"
      title={title}
      className={className}
      icon={
        <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path
            fillRule="evenodd"
            d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.28 7.22a.75.75 0 00-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 101.06 1.06L10 11.06l1.72 1.72a.75.75 0 101.06-1.06L11.06 10l1.72-1.72a.75.75 0 00-1.06-1.06L10 8.94 8.28 7.22z"
            clipRule="evenodd"
          />
        </svg>
      }
    >
      <p>{message}</p>

      {correlationId ? (
        <p className="mt-2 text-xs">
          Reference ID:{' '}
          <code className="rounded-sm bg-surface px-1.5 py-0.5 font-mono text-foreground">
            {correlationId}
          </code>
        </p>
      ) : null}

      {onRetry ? (
        <div className="mt-3">
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {retryLabel}
          </Button>
        </div>
      ) : null}
    </Callout>
  );
}
