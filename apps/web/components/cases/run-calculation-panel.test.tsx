import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations } from '../test-utils/axe';
import { RunCalculationPanel } from './run-calculation-panel';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

describe('RunCalculationPanel', () => {
  beforeEach(() => {
    pushMock.mockReset();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('disables Run calculation when no revision is saved and passes axe-core', async () => {
    const { container } = render(
      <RunCalculationPanel
        caseId="11111111-1111-4111-8111-111111111111"
        revisionNo={null}
        currency="USD"
      />,
    );

    expect(screen.getByText('Save a revision first')).toBeTruthy();
    const runBtn = screen.getByRole('button', { name: 'Run calculation' }) as HTMLButtonElement;
    expect(runBtn.disabled).toBe(true);
    await expectNoAxeViolations(container);
  });

  it('validates driver selection and surfaces ERR-CALC-001 from EP-009', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: 'csrf-123' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 'ERR-CALC-001',
            title: 'No applicable Rule Pack',
            status: 422,
            correlationId: 'corr-calc-1',
          }),
          {
            status: 422,
            headers: {
              'content-type': 'application/problem+json',
              'x-correlation-id': 'corr-calc-1',
            },
          },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <RunCalculationPanel
        caseId="11111111-1111-4111-8111-111111111111"
        revisionNo={1}
        currency="USD"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Run calculation' }));

    await waitFor(() => {
      expect(screen.getByText(/No published Rule Pack matches/i)).toBeTruthy();
      expect(screen.getByText(/corr-calc-1/)).toBeTruthy();
    });
  });

  it('submits valid drivers to EP-009 and navigates to /cases/[id]/runs/[runId]', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: 'csrf-123' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            runId: '22222222-2222-4222-8222-222222222222',
            resultsHash: 'sha256:abc',
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <RunCalculationPanel
        caseId="11111111-1111-4111-8111-111111111111"
        revisionNo={1}
        currency="USD"
      />,
    );

    fireEvent.click(screen.getByLabelText('List price perturbation'));
    fireEvent.click(screen.getByRole('button', { name: 'Run calculation' }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith(
        '/cases/11111111-1111-4111-8111-111111111111/runs/22222222-2222-4222-8222-222222222222',
      );
    });
  });

  it('shows unsaved changes warning only when hasUnsavedChanges is true for a saved revision', () => {
    const { rerender } = render(
      <RunCalculationPanel
        caseId="11111111-1111-4111-8111-111111111111"
        revisionNo={1}
        currency="USD"
        hasUnsavedChanges={false}
      />,
    );

    expect(screen.queryByText('Unsaved input edits')).toBeNull();

    rerender(
      <RunCalculationPanel
        caseId="11111111-1111-4111-8111-111111111111"
        revisionNo={1}
        currency="USD"
        hasUnsavedChanges={true}
      />,
    );

    expect(screen.getByText('Unsaved input edits')).toBeTruthy();
    expect(
      screen.getByText(/Running a calculation now will evaluate saved Revision #1/i),
    ).toBeTruthy();
  });
});
