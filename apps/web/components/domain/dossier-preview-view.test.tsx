import { SCENARIO_DISCLAIMER_TEXT, parseCaseId, parseRevisionId, parseRunId } from '@nimphy/domain';
import {
  DOSSIER_LOCKED_SECTIONS,
  DOSSIER_PREVIEW_NOTICE_TEXT,
  DOSSIER_PREVIEW_SCHEMA_VERSION,
  type DossierFreePreview,
} from '@nimphy/documents';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { DossierPreviewSnapshotDto } from '../../lib/dossiers/use-cases';
import { expectNoAxeViolations } from '../test-utils/axe';
import { DossierPreviewView } from './dossier-preview-view';

afterEach(() => {
  cleanup();
});

function makeSnapshot(): DossierPreviewSnapshotDto {
  return {
    dossierId: '88888888-8888-4888-8888-000000000001',
    runId: '55555555-5555-4555-8555-555555555555',
    version: 1,
    format: 'markdown',
    contentHash: `sha256:${'a'.repeat(64)}`,
    storageKey: null,
    memoId: null,
    createdAt: '2026-12-10T11:00:00.000Z',
  };
}

function makePreview(overrides?: { readonly unreachable?: boolean }): DossierFreePreview {
  return {
    previewSchemaVersion: DOSSIER_PREVIEW_SCHEMA_VERSION,
    identity: {
      caseId: parseCaseId('33333333-3333-4333-8333-333333333333'),
      caseTitle: 'Test Book Dossier',
      revisionId: parseRevisionId('44444444-4444-4444-8444-444444444444'),
      revisionNo: 1,
      runId: parseRunId('55555555-5555-4555-8555-555555555555'),
      asOf: '2026-12-10',
      engineVersion: '0.1.0',
      rulePackKey: 'TEST_EBOOK_STANDARD',
      rulePackVersion: '1.0.0',
      marketplace: 'TEST_MARKETPLACE',
      format: 'ebook',
      currency: 'USD',
    },
    executiveSummary: {
      headline: 'Deterministic summary for Test Book Dossier',
      summaryText: 'Base scenario models 400 units at $4.99 list price.',
      source: 'deterministic_non_ai',
    },
    headlineMetrics: {
      baseUnits: 400,
      baseListPrice: { amountMinor: 499, currency: 'USD', formatted: '$4.99' },
      baseRevenue: { amountMinor: 199600, currency: 'USD', formatted: '$1,996.00' },
      baseNetContribution: { amountMinor: 133600, currency: 'USD', formatted: '$1,336.00' },
    },
    breakEven: overrides?.unreachable
      ? {
          reachable: false,
          statusLabel: 'Not reachable',
          unreachableReason: 'NEGATIVE_CONTRIBUTION',
          fixedCost: { amountMinor: 90000, currency: 'USD', formatted: '$900.00' },
          unitContribution: null,
          unitContributionDisplay: 'Unavailable',
        }
      : {
          reachable: true,
          statusLabel: 'Reachable',
          units: 270,
          revenue: { amountMinor: 134730, currency: 'USD', formatted: '$1,347.30' },
          fixedCost: { amountMinor: 90000, currency: 'USD', formatted: '$900.00' },
          unitContribution: { amountMinor: 334, currency: 'USD', formatted: '$3.34' },
          unitContributionDisplay: '$3.34',
        },
    missingEvidenceWarnings: {
      count: 1,
      fields: ['listPrice'],
      hasWarnings: true,
      warningMessage: '1 input field lacks attached evidence: listPrice.',
    },
    disclaimers: {
      isIllustrative: true,
      scenarioDisclaimer: SCENARIO_DISCLAIMER_TEXT,
      previewNotice: DOSSIER_PREVIEW_NOTICE_TEXT,
    },
    lockedSections: DOSSIER_LOCKED_SECTIONS,
  };
}

describe('DossierPreviewView', () => {
  it('renders free preview sections, disclaimers, and locked-section explanations with zero axe violations', async () => {
    const { container } = render(
      <DossierPreviewView snapshot={makeSnapshot()} preview={makePreview()} />,
    );

    expect(screen.getByRole('heading', { name: 'Test Book Dossier' })).toBeTruthy();
    expect(screen.getByText(SCENARIO_DISCLAIMER_TEXT)).toBeTruthy();
    expect(screen.getByText(DOSSIER_PREVIEW_NOTICE_TEXT)).toBeTruthy();
    expect(screen.getByText('$1,996.00')).toBeTruthy();
    expect(screen.getByText('$1,336.00')).toBeTruthy();
    expect(screen.getByText('270')).toBeTruthy();
    expect(screen.getByText('listPrice')).toBeTruthy();
    expect(screen.getByText('Detailed Scenario Tables')).toBeTruthy();
    expect(screen.getByText('Sensitivity Analysis')).toBeTruthy();

    await expectNoAxeViolations(container);
  });

  it('renders Unavailable when unitContribution is null for unreachable break-even', () => {
    render(
      <DossierPreviewView snapshot={makeSnapshot()} preview={makePreview({ unreachable: true })} />,
    );

    expect(screen.getByText('Not reachable')).toBeTruthy();
    expect(screen.getByText('Unavailable')).toBeTruthy();
    expect(screen.getByText('Negative unit contribution')).toBeTruthy();
  });
});
