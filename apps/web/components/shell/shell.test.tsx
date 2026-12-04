import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations } from '../test-utils/axe';
import { AppShell } from './index';

const clerkMockState = vi.hoisted(() => ({
  authState: 'signed-out' as 'signed-out' | 'signed-in',
}));

vi.mock('@clerk/nextjs', () => ({
  Show: ({ when, children }: { when: string; children: ReactNode }) =>
    when === clerkMockState.authState ? <>{children}</> : null,
  SignInButton: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SignUpButton: ({ children }: { children?: ReactNode }) => <>{children}</>,
  UserButton: () => (
    <button type="button" aria-label="User account">
      User account
    </button>
  ),
}));

const originalPublishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

afterEach(() => {
  cleanup();
  if (originalPublishableKey === undefined) {
    delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  } else {
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = originalPublishableKey;
  }
});

describe('Application Shell', () => {
  beforeEach(() => {
    clerkMockState.authState = 'signed-out';
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = 'pk_test_configured';
  });

  it('renders skip-to-content link, landmarks, and valid navigation links', () => {
    render(
      <AppShell>
        <h1>Page title</h1>
      </AppShell>,
    );

    const skipLink = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skipLink.getAttribute('href')).toBe('#main-content');

    expect(screen.getByRole('banner')).toBeDefined();
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeDefined();
    const main = screen.getByRole('main');
    expect(main.getAttribute('id')).toBe('main-content');
    expect(screen.getByRole('contentinfo')).toBeDefined();

    // Only links to existing routes
    const homeLink = screen.getByRole('link', { name: 'Home' });
    expect(homeLink.getAttribute('href')).toBe('/');
  });

  it('switches auth controls between signed-out and signed-in states', () => {
    const { rerender } = render(
      <AppShell>
        <h1>Page title</h1>
      </AppShell>,
    );

    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Get started' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'User account' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Cases' })).toBeNull();

    clerkMockState.authState = 'signed-in';
    rerender(
      <AppShell>
        <h1>Page title</h1>
      </AppShell>,
    );

    expect(screen.getByRole('button', { name: 'User account' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Cases' }).getAttribute('href')).toBe('/cases');
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });

  it('omits Clerk auth controls when publishable key is absent', () => {
    delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
    render(
      <AppShell>
        <h1>Page title</h1>
      </AppShell>,
    );

    expect(screen.getByRole('link', { name: 'Nimphy' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Home' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Get started' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'User account' })).toBeNull();
  });

  it('passes automated axe accessibility checks in signed-out and signed-in states', async () => {
    const { container, rerender } = render(
      <AppShell>
        <h1>Page title</h1>
        <p>Main content area.</p>
      </AppShell>,
    );
    await expectNoAxeViolations(container);

    clerkMockState.authState = 'signed-in';
    rerender(
      <AppShell>
        <h1>Page title</h1>
        <p>Main content area.</p>
      </AppShell>,
    );
    await expectNoAxeViolations(container);
  });
});
