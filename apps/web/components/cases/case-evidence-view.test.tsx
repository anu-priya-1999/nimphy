import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations } from '../test-utils/axe';
import { CaseEvidenceView, type CaseEvidenceRevisionData } from './case-evidence-view';

const CASE_ID = '11111111-1111-4111-8111-111111111111';
const REV_ID = '22222222-2222-4222-8222-222222222222';

function makeRevision(overrides?: Partial<CaseEvidenceRevisionData>): CaseEvidenceRevisionData {
  return {
    revisionId: REV_ID,
    revisionNo: 1,
    inputsSchemaVersion: 1,
    inputsHash: 'sha256-rev-1',
    createdAt: '2026-11-30T10:00:00.000Z',
    inputs: {
      marketplace: 'Amazon KDP US',
      format: 'paperback',
      listPrice: {
        value: { amountMinor: 1499, currency: 'USD' },
        provenance: 'user_input',
      },
      unitProductionCost: {
        value: { amountMinor: 450, currency: 'USD' },
        provenance: 'estimate',
        evidenceRefs: ['rev-ref-1'],
      },
      fixedCosts: [
        {
          label: 'Copyediting',
          value: { amountMinor: 90000, currency: 'USD' },
          provenance: 'official_fact',
        },
      ],
      scenarios: {
        low: { units: 100, listPriceMinor: 1299 },
        base: { units: 400, listPriceMinor: 1499 },
        high: { units: 1200, listPriceMinor: 1799 },
      },
    },
    evidenceItems: [],
    ...overrides,
  };
}

describe('CaseEvidenceView', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders empty guidance when the case has no saved revision yet and passes axe', async () => {
    const { container } = render(
      <CaseEvidenceView
        caseId={CASE_ID}
        caseTitle="Sci-Fi Novel"
        caseStatus="active"
        initialRevision={null}
      />,
    );

    expect(screen.getByRole('heading', { name: 'No saved revision yet' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to input form' }).getAttribute('href')).toBe(
      `/cases/${CASE_ID}/inputs`,
    );

    await expectNoAxeViolations(container);
  });

  it('renders empty evidence state and missing-evidence coverage from revision evidenceRefs', () => {
    render(
      <CaseEvidenceView
        caseId={CASE_ID}
        caseTitle="Sci-Fi Novel"
        caseStatus="active"
        initialRevision={makeRevision()}
      />,
    );

    expect(screen.getByText('No evidence attached yet')).toBeTruthy();
    expect(screen.getByText('2 missing fields')).toBeTruthy();
    expect(screen.getByText('Covered by: Revision reference')).toBeTruthy();
  });

  it('renders attached evidence with provenance, kind, and plain-text untrusted sourceRef (no unsafe links) and passes axe', async () => {
    const xssPayload = 'https://evil.example/<script>alert(1)</script>';
    const { container } = render(
      <CaseEvidenceView
        caseId={CASE_ID}
        caseTitle="Sci-Fi Novel"
        caseStatus="active"
        initialRevision={makeRevision({
          evidenceItems: [
            {
              id: '33333333-3333-4333-8333-333333333333',
              revisionId: REV_ID,
              fieldPath: 'listPrice',
              provenance: 'official_fact',
              kind: 'url',
              summary: '<b>KDP pricing tier</b> verified.',
              sourceRef: xssPayload,
              capturedAt: '2026-11-30',
              createdAt: '2026-11-30T10:05:00.000Z',
            },
          ],
        })}
      />,
    );

    expect(screen.getByText('Attached Evidence (1)')).toBeTruthy();
    expect(screen.getByText('1 missing field')).toBeTruthy();
    expect(screen.getAllByText('URL reference').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Official fact').length).toBeGreaterThanOrEqual(1);

    // Summary and sourceRef must be rendered as plain text, never HTML or clickable <a>
    expect(screen.getByText('<b>KDP pricing tier</b> verified.')).toBeTruthy();
    expect(screen.getByText(xssPayload)).toBeTruthy();
    expect(container.querySelector(`a[href="${xssPayload}"]`)).toBeNull();
    expect(container.querySelector('script')).toBeNull();

    await expectNoAxeViolations(container);
  });

  it('validates required summary before submitting', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CaseEvidenceView
        caseId={CASE_ID}
        caseTitle="Sci-Fi Novel"
        caseStatus="active"
        initialRevision={makeRevision()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Attach evidence' }));

    await waitFor(() => {
      expect(screen.getByText(/Please fix 1 validation issue/i)).toBeTruthy();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('attaches evidence to a missing field and resolves missing-evidence status immediately', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: 'csrf-123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: '44444444-4444-4444-8444-444444444444',
            revisionId: REV_ID,
            fieldPath: 'listPrice',
            provenance: 'official_fact',
            kind: 'document_ref',
            summary: 'Publisher catalog rate sheet for 2026.',
            sourceRef: 'CAT-2026-US',
            capturedAt: '2026-11-30',
            createdAt: '2026-11-30T10:15:00.000Z',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CaseEvidenceView
        caseId={CASE_ID}
        caseTitle="Sci-Fi Novel"
        caseStatus="active"
        initialRevision={makeRevision()}
      />,
    );

    expect(screen.getByText('2 missing fields')).toBeTruthy();

    // Quick-select listPrice from MissingEvidenceList
    fireEvent.click(screen.getByRole('button', { name: 'Attach for List price' }));

    fireEvent.change(screen.getByLabelText(/^Provenance/i), {
      target: { value: 'official_fact' },
    });
    fireEvent.change(screen.getByLabelText(/^Evidence kind/i), {
      target: { value: 'document_ref' },
    });
    fireEvent.change(screen.getByLabelText(/^Summary/i), {
      target: { value: 'Publisher catalog rate sheet for 2026.' },
    });
    fireEvent.change(screen.getByLabelText(/^Source reference/i), {
      target: { value: 'CAT-2026-US' },
    });
    fireEvent.change(screen.getByLabelText(/^Captured date/i), {
      target: { value: '2026-11-30' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Attach evidence' }));

    await waitFor(() => {
      expect(screen.getByText('Evidence attached')).toBeTruthy();
    });

    expect(screen.getByText('Attached Evidence (1)')).toBeTruthy();
    expect(screen.getByText('Publisher catalog rate sheet for 2026.')).toBeTruthy();
    expect(screen.getByText('1 missing field')).toBeTruthy();
    expect(screen.getByText('Covered by: 1 attached item')).toBeTruthy();
  });

  it('displays ErrorBanner with correlation ID when the server returns an error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ csrfToken: 'csrf-123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 'ERR-SYS-001',
            title: 'Temporary persistence failure.',
            status: 500,
            correlationId: 'corr-ev-500',
          }),
          {
            status: 500,
            headers: {
              'Content-Type': 'application/json',
              'x-correlation-id': 'corr-ev-500',
            },
          },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CaseEvidenceView
        caseId={CASE_ID}
        caseTitle="Sci-Fi Novel"
        caseStatus="active"
        initialRevision={makeRevision()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/^Summary/i), {
      target: { value: 'Valid summary text.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Attach evidence' }));

    await waitFor(() => {
      expect(screen.getByText('Temporary persistence failure.')).toBeTruthy();
    });
    expect(screen.getByText(/corr-ev-500/)).toBeTruthy();
  });

  it('validates v2 revisions using inputsSchemaVersion 2 and displays platformCostOverride and additionalUnitCosts', () => {
    const v2Rev = makeRevision({
      inputsSchemaVersion: 2,
      inputs: {
        marketplace: 'Amazon KDP US',
        format: 'paperback',
        listPrice: {
          value: { amountMinor: 1499, currency: 'USD' },
          provenance: 'user_input',
        },
        platformCostOverride: {
          value: { amountMinor: 450, currency: 'USD' },
          provenance: 'estimate',
        },
        additionalUnitCosts: [
          {
            label: 'Fulfillment',
            value: { amountMinor: 120, currency: 'USD' },
            provenance: 'official_fact',
          },
        ],
        fixedCosts: [],
        scenarios: {
          low: { units: 100, listPriceMinor: 1299 },
          base: { units: 400, listPriceMinor: 1499 },
          high: { units: 1200, listPriceMinor: 1799 },
        },
      },
    });

    render(
      <CaseEvidenceView
        caseId={CASE_ID}
        caseTitle="Sci-Fi Novel"
        caseStatus="active"
        initialRevision={v2Rev}
      />,
    );

    expect(
      screen.getByRole('option', { name: /Platform cost override \(platformCostOverride\)/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole('option', {
        name: /Additional unit cost: Fulfillment \(additionalUnitCosts\[0\]\)/,
      }),
    ).toBeTruthy();
  });
});
