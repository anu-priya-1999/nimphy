import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RootLayout from './layout';

vi.mock('@clerk/nextjs', () => ({
  ClerkProvider: ({
    publishableKey,
    children,
  }: {
    publishableKey?: string;
    children: ReactNode;
  }) => (
    <div data-clerk-provider={publishableKey ?? 'missing'} data-testid="clerk-provider">
      {children}
    </div>
  ),
}));

const originalPublishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

afterEach(() => {
  if (originalPublishableKey === undefined) {
    delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  } else {
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = originalPublishableKey;
  }
});

describe('RootLayout ClerkProvider configuration', () => {
  it('renders ClerkProvider with publishableKey when configured', () => {
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = 'pk_test_configured';
    const html = renderToStaticMarkup(
      <RootLayout>
        <main>App content</main>
      </RootLayout>,
    );
    expect(html).toContain('data-clerk-provider="pk_test_configured"');
    expect(html).toContain('App content');
  });

  it('omits ClerkProvider when publishableKey is absent', () => {
    delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
    const html = renderToStaticMarkup(
      <RootLayout>
        <main>App content</main>
      </RootLayout>,
    );
    expect(html).not.toContain('data-clerk-provider');
    expect(html).toContain('App content');
  });
});
