import Link from 'next/link';
import type { ReactNode } from 'react';
import { Callout } from '../ui/callout';

export interface UnauthorizedStateProps {
  title?: string;
  message?: string;
  signInHref?: string;
  signInLabel?: string;
  action?: ReactNode;
  className?: string;
}

export function UnauthorizedState({
  title = 'Sign in required',
  message = 'You need to sign in to view or manage this resource.',
  signInHref = '/sign-in',
  signInLabel = 'Sign in',
  action,
  className = '',
}: UnauthorizedStateProps) {
  return (
    <Callout
      variant="warning"
      role="status"
      title={title}
      className={className}
      icon={
        <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path
            fillRule="evenodd"
            d="M10 1a4.5 4.5 0 00-4.5 4.5V9H5a2 2 0 00-2 2v6a2 2 0 002 2h10a2 2 0 002-2v-6a2 2 0 00-2-2h-.5V5.5A4.5 4.5 0 0010 1zm3 8V5.5a3 3 0 10-6 0V9h6z"
            clipRule="evenodd"
          />
        </svg>
      }
    >
      <p>{message}</p>
      <div className="mt-3">
        {action ?? (
          <Link
            href={signInHref}
            className="inline-flex h-8 items-center justify-center rounded-sm border border-border-strong bg-surface px-3 text-xs font-medium text-foreground shadow-sm transition-colors hover:bg-secondary-hover"
          >
            {signInLabel}
          </Link>
        )}
      </div>
    </Callout>
  );
}
