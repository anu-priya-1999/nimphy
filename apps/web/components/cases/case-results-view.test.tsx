import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { CalculationRunClientDto } from '@/lib/calculations/shared-validation';
import { expectNoAxeViolations } from '../test-utils/axe';
import { CaseResultsView } from './case-results-view';

function makeRunDto(overrides?: { readonly runId?: string }): CalculationRunClientDto {
  const money = (amountMinor: number) => ({ amountMinor, currency: 'USD' as const });

  return {
    runId: overrides?.runId ?? 'run-abc-123',
    revisionId: 'rev-1',
    ruleRef: {
      id: 'pack-1',
      packKey: 'AMAZON_KDP_US_EBOOK',
      version: '1.0.0',
      contentHash: 'sha256:pack',
      marketplace: 'Amazon KDP US',
      format: 'ebook',
      currency: 'USD',
    },
    engineVersion: '1.0.0',
    asOf: '2026-11-30',
    resultsHash: 'sha256:results1234567890abcdef',
    scenarios: {
      low: {
        scenarioName: 'low',
        units: 100,
        listPrice: money(299),
        revenue: money(29900),
        grossRoyalty: money(20930),
        applicableCost: money(1500),
        netContribution: money(19430),
      },
      base: {
        scenarioName: 'base',
        units: 500,
        listPrice: money(499),
        revenue: money(249500),
        grossRoyalty: money(174650),
        applicableCost: money(7500),
        netContribution: money(167150),
      },
      high: {
        scenarioName: 'high',
        units: 1000,
        listPrice: money(999),
        revenue: money(999000),
        grossRoyalty: money(699300),
        applicableCost: money(15000),
        netContribution: money(684300),
      },
      ordering: {
        areInputsMonotonicallyOrdered: true,
        areTotalsMonotonicallyOrdered: true,
        netContributionOrderingSatisfied: true,
        revenueOrderingSatisfied: true,
      },
    },
    breakEven: {
      reachable: true,
      units: 50,
      revenue: money(24950),
      fixedCost: money(16700),
      unitContributionMinor: 334,
    },
    sensitivity: {
      rankingMetric: 'total_net_contribution',
      declaredDrivers: [],
      rankedDrivers: [],
    },
    missingEvidence: [],
    isIllustrative: true,
    disclaimer: 'Illustrative scenario only.',
    createdAt: '2026-11-30T12:00:00.000Z',
  };
}

describe('CaseResultsView', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders an accessible View Dossier link using the current caseId and runId', async () => {
    const caseId = 'case-1111-2222';
    const runId = 'run-3333-4444';

    const { container } = render(
      <CaseResultsView
        caseId={caseId}
        caseTitle="Sci-Fi Novel"
        caseStatus="active"
        revisionNo={1}
        run={makeRunDto({ runId })}
      />,
    );

    expect(screen.getByRole('link', { name: 'Edit inputs' }).getAttribute('href')).toBe(
      `/cases/${caseId}/inputs`,
    );
    expect(screen.getByRole('link', { name: 'Review evidence' }).getAttribute('href')).toBe(
      `/cases/${caseId}/evidence`,
    );
    expect(screen.getByRole('link', { name: 'View Dossier' }).getAttribute('href')).toBe(
      `/cases/${caseId}/runs/${runId}/dossier`,
    );

    await expectNoAxeViolations(container);
  });

  it('updates View Dossier href dynamically for different caseId and runId values', () => {
    const otherCaseId = 'case-9999-aaaa';
    const otherRunId = 'run-8888-bbbb';

    render(
      <CaseResultsView
        caseId={otherCaseId}
        caseTitle="Mystery Novel"
        caseStatus="active"
        revisionNo={2}
        run={makeRunDto({ runId: otherRunId })}
      />,
    );

    expect(screen.getByRole('link', { name: 'View Dossier' }).getAttribute('href')).toBe(
      `/cases/${otherCaseId}/runs/${otherRunId}/dossier`,
    );
  });
});
