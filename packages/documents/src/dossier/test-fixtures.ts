import { SCENARIO_DISCLAIMER_TEXT } from '@nimphy/domain';
import type { DossierAssemblyInput, DossierMemoSnapshotInput } from './types';

export const TEST_CASE_ID = '11111111-1111-4111-8111-111111111111';
export const TEST_REVISION_ID = '22222222-2222-4222-8222-222222222222';
export const TEST_OTHER_REVISION_ID = '22222222-2222-4222-8222-999999999999';
export const TEST_RUN_ID = '33333333-3333-4333-8333-333333333333';
export const TEST_OTHER_RUN_ID = '33333333-3333-4333-8333-999999999999';
export const TEST_RULE_PACK_ID = '44444444-4444-4444-8444-444444444444';
export const TEST_MEMO_ID = '55555555-5555-4555-8555-555555555555';

type DeepMutable<T> = {
  -readonly [K in keyof T]: T[K] extends object ? DeepMutable<T[K]> : T[K];
};

export function createValidDossierInput(): DeepMutable<DossierAssemblyInput> & {
  memo: DeepMutable<DossierMemoSnapshotInput>;
} {
  return {
    businessCase: {
      caseId: TEST_CASE_ID,
      title: 'Indie Sci-Fi Novel Launch (Paperback US)',
      revisionId: TEST_REVISION_ID,
      revisionNo: 2,
      inputsHash: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    },
    run: {
      runId: TEST_RUN_ID,
      revisionId: TEST_REVISION_ID,
      engineVersion: '0.1.0',
      asOf: '2026-11-15',
      resultsHash: 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      createdAt: '2026-11-15T12:00:00.000Z',
      ruleRef: {
        id: TEST_RULE_PACK_ID,
        packKey: 'TEST_PAPERBACK_US',
        version: '1.0.0',
        contentHash: 'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
        marketplace: 'TEST_MARKETPLACE_US',
        format: 'paperback',
        currency: 'USD',
      },
      scenarios: {
        low: {
          scenarioName: 'low',
          units: 250,
          listPrice: { amountMinor: 1499, currency: 'USD', formatted: '14.99 USD' },
          revenue: { amountMinor: 374750, currency: 'USD', formatted: '3747.50 USD' },
          grossRoyalty: { amountMinor: 224850, currency: 'USD', formatted: '2248.50 USD' },
          applicableCost: { amountMinor: 112500, currency: 'USD', formatted: '1125.00 USD' },
          netContribution: { amountMinor: 112350, currency: 'USD', formatted: '1123.50 USD' },
        },
        base: {
          scenarioName: 'base',
          units: 1000,
          listPrice: { amountMinor: 1499, currency: 'USD', formatted: '14.99 USD' },
          revenue: { amountMinor: 1499000, currency: 'USD', formatted: '14990.00 USD' },
          grossRoyalty: { amountMinor: 899400, currency: 'USD', formatted: '8994.00 USD' },
          applicableCost: { amountMinor: 450000, currency: 'USD', formatted: '4500.00 USD' },
          netContribution: { amountMinor: 449400, currency: 'USD', formatted: '4494.00 USD' },
        },
        high: {
          scenarioName: 'high',
          units: 2500,
          listPrice: { amountMinor: 1499, currency: 'USD', formatted: '14.99 USD' },
          revenue: { amountMinor: 3747500, currency: 'USD', formatted: '37475.00 USD' },
          grossRoyalty: { amountMinor: 2248500, currency: 'USD', formatted: '22485.00 USD' },
          applicableCost: { amountMinor: 1125000, currency: 'USD', formatted: '11250.00 USD' },
          netContribution: { amountMinor: 1123500, currency: 'USD', formatted: '11235.00 USD' },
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
        units: 446,
        revenue: { amountMinor: 668554, currency: 'USD', formatted: '6685.54 USD' },
        fixedCost: { amountMinor: 200000, currency: 'USD', formatted: '2000.00 USD' },
        unitContribution: { amountMinor: 449, currency: 'USD', formatted: '4.49 USD' },
      },
      sensitivity: {
        rankingMetric: 'impactScore',
        rankedDrivers: [
          {
            rank: 1,
            driver: 'listPrice',
            perturbation: '10%',
            baselineNetContribution: {
              amountMinor: 449400,
              currency: 'USD',
              formatted: '4494.00 USD',
            },
            lowerNetContribution: {
              amountMinor: 359460,
              currency: 'USD',
              formatted: '3594.60 USD',
            },
            upperNetContribution: {
              amountMinor: 539340,
              currency: 'USD',
              formatted: '5393.40 USD',
            },
            deltaLower: { amountMinor: -89940, currency: 'USD', formatted: '-899.40 USD' },
            deltaUpper: { amountMinor: 89940, currency: 'USD', formatted: '899.40 USD' },
            impactScore: { amountMinor: 179880, currency: 'USD', formatted: '1798.80 USD' },
          },
          {
            rank: 2,
            driver: 'units',
            perturbation: '10%',
            baselineNetContribution: {
              amountMinor: 449400,
              currency: 'USD',
              formatted: '4494.00 USD',
            },
            lowerNetContribution: {
              amountMinor: 404460,
              currency: 'USD',
              formatted: '4044.60 USD',
            },
            upperNetContribution: {
              amountMinor: 494340,
              currency: 'USD',
              formatted: '4943.40 USD',
            },
            deltaLower: { amountMinor: -44940, currency: 'USD', formatted: '-449.40 USD' },
            deltaUpper: { amountMinor: 44940, currency: 'USD', formatted: '449.40 USD' },
            impactScore: { amountMinor: 89880, currency: 'USD', formatted: '898.80 USD' },
          },
        ],
      },
      provenance: [
        { field: 'scenarios.base.units', provenance: 'estimate' },
        { field: 'listPrice', provenance: 'user_input' },
        { field: 'fixedCosts[0]', provenance: 'assumption' },
      ],
      missingEvidence: ['scenarios.high.units'],
      disclaimer: SCENARIO_DISCLAIMER_TEXT,
      trace: {
        engineVersion: '0.1.0',
        baseUnits: 1000,
      },
    },
    memo: {
      memoId: TEST_MEMO_ID,
      runId: TEST_RUN_ID,
      revisionId: TEST_REVISION_ID,
      promptId: 'memo_draft',
      promptVersion: '1.0.0',
      modelId: 'fake-llm-v1',
      validationStatus: 'passed',
      content: {
        summary:
          'Under the illustrative base scenario, net contribution is 4494.00 USD across 1000 units.',
        sections: [
          {
            heading: 'executive_summary',
            paragraphs: [
              {
                text: 'Base scenario net contribution is 4494.00 USD with break-even at 446 units.',
                numberRefs: ['{{N:base.netContribution}}', '{{N:breakEven.units}}'],
              },
            ],
          },
          {
            heading: 'sensitivity_drivers',
            paragraphs: [
              {
                text: 'List price is the top-ranked sensitivity driver with an impact score of 1798.80 USD.',
                numberRefs: ['{{N:sensitivity.0.impactScore}}'],
              },
            ],
          },
        ],
        uncertainties: ['Unit volume in scenarios.base.units is an estimate and may vary.'],
        missingEvidenceNotes: [
          'High-scenario demand (scenarios.high.units) lacks supporting evidence.',
        ],
        questionsToInvestigate: ['What pre-order conversion rate supports the base unit estimate?'],
        disclaimerAcknowledged: true,
      },
    },
    evidenceItems: [
      {
        revisionId: TEST_REVISION_ID,
        kind: 'quote',
        fieldPath: 'fixedCosts[0]',
        provenance: 'assumption',
        summary: 'Cover design and editing budget quoted at 2000.00 USD.',
        sourceRef: 'Designer email quote #42',
        capturedAt: '2026-11-10',
      },
    ],
  };
}
