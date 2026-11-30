import { cleanup, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppHeader } from '@/components/shell/app-header';
import RootLayout from './layout';
import HomePage from './page';

const originalPublishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

describe('Clerk unconfigured behavior (real @clerk/nextjs)', () => {
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  });

  afterEach(() => {
    cleanup();
    if (originalPublishableKey === undefined) {
      delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
    } else {
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = originalPublishableKey;
    }
  });

  it('renders AppHeader without provider-context errors when publishable key is absent', () => {
    expect(() => render(<AppHeader />)).not.toThrow();
    expect(screen.getByRole('link', { name: 'Nimphy' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Home' })).toBeDefined();
    expect(screen.queryByRole('button', { name: /sign in/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /get started/i })).toBeNull();
  });

  it('renders anonymous HomePage without provider-context errors when publishable key is absent', () => {
    expect(() => render(<HomePage />)).not.toThrow();
    expect(
      screen.getByRole('heading', {
        name: /author royalty estimation & business case analysis/i,
      }),
    ).toBeDefined();
    expect(screen.getByRole('note', { name: /disclaimer/i })).toBeDefined();
  });

  it('omits ClerkProvider in RootLayout when publishable key is absent', () => {
    const html = renderToStaticMarkup(
      <RootLayout>
        <main>Anonymous shell content</main>
      </RootLayout>,
    );
    expect(html).toContain('Anonymous shell content');
  });
});
