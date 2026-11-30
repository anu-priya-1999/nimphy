export interface LoadingStateProps {
  label?: string;
  description?: string;
  className?: string;
}

export function LoadingState({
  label = 'Loading...',
  description,
  className = '',
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={[
        'flex flex-col items-center justify-center rounded-lg border border-border bg-surface p-8 text-center shadow-sm',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <svg
        className="h-6 w-6 animate-spin text-accent"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <circle
          className="opacity-25"
          cx="12"
          cy="12"
          r="10"
          stroke="currentColor"
          strokeWidth="4"
        />
        <path
          className="opacity-75"
          fill="currentColor"
          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
        />
      </svg>
      <p className="mt-3 text-sm font-medium text-foreground">{label}</p>
      {description ? <p className="mt-1 text-xs text-foreground-muted">{description}</p> : null}
    </div>
  );
}
