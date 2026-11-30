import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations } from '../test-utils/axe';
import { Button } from '../ui/button';
import { EmptyState, ErrorBanner, LoadingState, UnauthorizedState } from './index';

afterEach(() => {
  cleanup();
});

describe('State Components', () => {
  it('renders ErrorBanner with safe message, correlation ID, and retry callback', () => {
    const onRetry = vi.fn();
    render(
      <ErrorBanner
        message="Unable to load case details right now."
        correlationId="req-1234-abcd"
        onRetry={onRetry}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Something went wrong');
    expect(alert.textContent).toContain('Unable to load case details right now.');
    expect(alert.textContent).toContain('req-1234-abcd');

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders LoadingState with polite status semantics', () => {
    render(<LoadingState label="Calculating scenarios..." description="Please wait." />);
    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toContain('Calculating scenarios...');
    expect(status.textContent).toContain('Please wait.');
  });

  it('renders EmptyState with title, description, and action', () => {
    render(
      <EmptyState
        title="No evidence items"
        description="Attach publisher rate cards or quotes to support your assumptions."
        action={<Button>Add evidence</Button>}
      />,
    );
    expect(screen.getByRole('heading', { name: 'No evidence items' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Add evidence' })).toBeDefined();
  });

  it('renders UnauthorizedState with sign-in link', () => {
    render(<UnauthorizedState />);
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Sign in required');
    const link = screen.getByRole('link', { name: 'Sign in' });
    expect(link.getAttribute('href')).toBe('/sign-in');
  });

  it('passes automated axe accessibility checks across all state components', async () => {
    const { container } = render(
      <div>
        <ErrorBanner message="Service temporarily unavailable." correlationId="corr-99" />
        <LoadingState label="Loading cases..." />
        <EmptyState title="No cases yet" description="Create a case to begin." />
        <UnauthorizedState />
      </div>,
    );

    await expectNoAxeViolations(container);
  });
});
