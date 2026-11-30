import { SCENARIO_DISCLAIMER_TEXT } from '@nimphy/domain';
import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations } from '@/components/test-utils/axe';
import HomePage from './page';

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

describe('HomePage', () => {
  beforeEach(() => {
    clerkMockState.authState = 'signed-out';
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = 'pk_test_configured';
  });

  it('renders the Nimphy heading, brand, and skip link', () => {
    render(<HomePage />);
    const heading = screen.getByRole('heading', {
      name: /author royalty estimation & business case analysis/i,
    });
    expect(heading).toBeDefined();
    expect(screen.getByText(/^Nimphy$/)).toBeDefined();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toBeDefined();
  });

  it('displays the canonical illustrative scenario disclaimer', () => {
    render(<HomePage />);
    const disclaimer = screen.getByRole('note', { name: /disclaimer/i });
    expect(disclaimer).toBeDefined();
    expect(disclaimer.textContent).toContain('Illustrative Scenario Disclaimer');
    expect(disclaimer.textContent).toContain(SCENARIO_DISCLAIMER_TEXT);
  });

  it('exposes both authentication actions when signed out (anonymous access)', () => {
    render(<HomePage />);
    expect(screen.getByRole('button', { name: /^sign in$/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /^get started$/i })).toBeDefined();
    expect(screen.queryByRole('button', { name: /user account/i })).toBeNull();
  });

  it('renders the user account control when signed in', () => {
    clerkMockState.authState = 'signed-in';
    render(<HomePage />);
    expect(screen.getByRole('button', { name: /user account/i })).toBeDefined();
    expect(screen.queryByRole('button', { name: /^sign in$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^get started$/i })).toBeNull();
  });

  it('omits Clerk controls on the anonymous homepage when publishable key is absent', () => {
    delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
    render(<HomePage />);
    expect(
      screen.getByRole('heading', {
        name: /author royalty estimation & business case analysis/i,
      }),
    ).toBeDefined();
    expect(screen.queryByRole('button', { name: /^sign in$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^get started$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /user account/i })).toBeNull();
  });

  it('passes automated axe accessibility checks', async () => {
    const { container } = render(<HomePage />);
    await expectNoAxeViolations(container);
  });
});
