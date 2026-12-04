import { Show, SignInButton, SignUpButton, UserButton } from '@clerk/nextjs';
import Link from 'next/link';
import { Suspense } from 'react';

export interface AppHeaderProps {
  className?: string;
}

export function AppHeader({ className = '' }: AppHeaderProps) {
  const isClerkConfigured = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

  return (
    <header className={['border-b border-border bg-surface', className].filter(Boolean).join(' ')}>
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="text-xl font-bold tracking-tight text-foreground hover:text-accent transition-colors"
          >
            Nimphy
          </Link>
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex flex-wrap items-center gap-2 sm:gap-3 text-sm font-medium"
        >
          <Link
            href="/"
            className="rounded-md px-3 py-2 text-foreground-muted hover:bg-secondary hover:text-foreground transition-colors"
          >
            Home
          </Link>

          {isClerkConfigured ? (
            <Suspense
              fallback={
                <span className="px-3 py-2 text-xs text-foreground-subtle">Loading...</span>
              }
            >
              <Show when="signed-out">
                <SignInButton>
                  <button
                    type="button"
                    className="inline-flex h-9 items-center justify-center rounded-md px-3.5 text-sm font-medium text-foreground-muted hover:bg-secondary hover:text-foreground transition-colors"
                  >
                    Sign in
                  </button>
                </SignInButton>

                <SignUpButton>
                  <button
                    type="button"
                    className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary-hover transition-colors"
                  >
                    Get started
                  </button>
                </SignUpButton>
              </Show>

              <Show when="signed-in">
                <Link
                  href="/cases"
                  className="rounded-md px-3 py-2 text-foreground-muted hover:bg-secondary hover:text-foreground transition-colors"
                >
                  Cases
                </Link>
                <UserButton />
              </Show>
            </Suspense>
          ) : null}
        </nav>
      </div>
    </header>
  );
}
