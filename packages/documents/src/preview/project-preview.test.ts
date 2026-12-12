import { SCENARIO_DISCLAIMER_TEXT } from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import { assembleDossier } from '../dossier/assemble-dossier';
import { createValidDossierInput } from '../dossier/test-fixtures';
import {
  DossierAssemblyIncompleteError,
  DossierAssemblyInconsistentError,
} from '../errors/document-error';
import { renderDossierMarkdown } from '../markdown/render-markdown';
import { DOSSIER_PREVIEW_SCHEMA_VERSION, projectDossierFreePreview } from './index';

describe('projectDossierFreePreview (OQ-004)', () => {
  it('projects a deterministic, deeply frozen free preview from a full dossier without memo content', () => {
    const input = createValidDossierInput();
    const dossierA = assembleDossier(input);
    const dossierB = assembleDossier(input);

    const previewA = projectDossierFreePreview(dossierA);
    const previewB = projectDossierFreePreview(dossierB);

    expect(previewA).toEqual(previewB);
    expect(previewA.previewSchemaVersion).toBe(DOSSIER_PREVIEW_SCHEMA_VERSION);
    expect(Object.isFrozen(previewA)).toBe(true);
    expect(Object.isFrozen(previewA.identity)).toBe(true);
    expect(Object.isFrozen(previewA.executiveSummary)).toBe(true);
    expect(Object.isFrozen(previewA.headlineMetrics)).toBe(true);
    expect(Object.isFrozen(previewA.breakEven)).toBe(true);
    expect(Object.isFrozen(previewA.missingEvidenceWarnings)).toBe(true);
    expect(Object.isFrozen(previewA.disclaimers)).toBe(true);
    expect(Object.isFrozen(previewA.lockedSections)).toBe(true);

    expect(previewA.executiveSummary.source).toBe('deterministic_non_ai');
    expect(previewA.disclaimers.isIllustrative).toBe(true);
    expect(previewA.disclaimers.scenarioDisclaimer).toContain(SCENARIO_DISCLAIMER_TEXT);
    expect(previewA.headlineMetrics.baseUnits).toBe(1000);
    expect(previewA.headlineMetrics.baseRevenue.formatted).toBe('14990.00 USD');
    expect(previewA.headlineMetrics.baseNetContribution.formatted).toBe('4494.00 USD');
    expect(previewA.missingEvidenceWarnings.hasWarnings).toBe(true);
    expect(previewA.missingEvidenceWarnings.fields).toEqual(input.run.missingEvidence);
  });

  it('supports assembling and rendering a deterministic dossier when memo is null', () => {
    const input = {
      ...createValidDossierInput(),
      memo: null,
    };
    const dossier = assembleDossier(input);
    expect(dossier.memo).toBeNull();
    expect(dossier.uncertainties).toEqual([]);
    expect(dossier.questionsToInvestigate).toEqual([]);

    const rendered = renderDossierMarkdown(dossier);
    expect(rendered.markdown).toContain('No AI memo attached.');

    const preview = projectDossierFreePreview(dossier);
    expect(preview.executiveSummary.source).toBe('deterministic_non_ai');
    expect(preview.headlineMetrics.baseUnits).toBe(1000);
  });

  it('structurally excludes all paid-only fields even when adversarial sentinel strings are present in paid fields', () => {
    const input = createValidDossierInput();
    const sentinelEvidence = 'SECRET_PAID_EVIDENCE_PAYLOAD_999';
    const sentinelMemo = 'SECRET_PAID_MEMO_NARRATIVE_888';
    const sentinelUncertainty = 'SECRET_PAID_UNCERTAINTY_777';
    const sentinelQuestion = 'SECRET_PAID_QUESTION_666';
    const sentinelTrace = 'SECRET_PAID_TRACE_555';

    input.memo = {
      ...input.memo!,
      content: {
        ...input.memo!.content,
        summary: sentinelMemo,
        sections: [
          {
            heading: 'executive_summary',
            paragraphs: [{ text: sentinelMemo, numberRefs: [] }],
          },
        ],
        uncertainties: [sentinelUncertainty],
        questionsToInvestigate: [sentinelQuestion],
      },
    };
    input.evidenceItems = [
      {
        kind: 'note',
        fieldPath: 'unitProductionCost',
        provenance: 'estimate',
        summary: sentinelEvidence,
        sourceRef: 'https://secret.example/evidence',
        capturedAt: '2026-11-28',
      },
    ];
    input.run = {
      ...input.run,
      trace: { secretStep: sentinelTrace },
    };

    const dossier = assembleDossier(input);
    const preview = projectDossierFreePreview(dossier);
    const serialized = JSON.stringify(preview);

    expect(serialized).not.toContain(sentinelEvidence);
    expect(serialized).not.toContain(sentinelMemo);
    expect(serialized).not.toContain(sentinelUncertainty);
    expect(serialized).not.toContain(sentinelQuestion);
    expect(serialized).not.toContain(sentinelTrace);
    expect(serialized).not.toContain('https://secret.example/evidence');

    // Structural key assertions: paid keys must not exist on preview
    const previewRecord = preview as unknown as Record<string, unknown>;
    expect(previewRecord['scenarios']).toBeUndefined();
    expect(previewRecord['sensitivity']).toBeUndefined();
    expect(previewRecord['trace']).toBeUndefined();
    expect(previewRecord['evidenceItems']).toBeUndefined();
    expect(previewRecord['provenance']).toBeUndefined();
    expect(previewRecord['estimatesAndAssumptions']).toBeUndefined();
    expect(previewRecord['memo']).toBeUndefined();
    expect(previewRecord['uncertainties']).toBeUndefined();
    expect(previewRecord['questionsToInvestigate']).toBeUndefined();
    expect(previewRecord['markdown']).toBeUndefined();
  });

  it('preserves unitContribution: null and renders Unavailable explicitly for unreachable break-even', () => {
    const input = createValidDossierInput();
    input.run = {
      ...input.run,
      breakEven: {
        reachable: false,
        unreachableReason: 'NEGATIVE_CONTRIBUTION',
        fixedCost: { amountMinor: 90000, currency: 'USD', formatted: '$900.00' },
        unitContribution: null,
      },
    };

    const dossier = assembleDossier(input);
    const preview = projectDossierFreePreview(dossier);

    expect(preview.breakEven.reachable).toBe(false);
    expect(preview.breakEven.statusLabel).toBe('Not reachable');
    expect(preview.breakEven.unitContribution).toBeNull();
    expect(preview.breakEven.unitContributionDisplay).toBe('Unavailable');
    expect(preview.executiveSummary.summaryText).toContain('unit contribution is Unavailable');
  });

  it('fails closed on missing dossier or missing SCENARIO_DISCLAIMER_TEXT', () => {
    expect(() =>
      projectDossierFreePreview(null as unknown as ReturnType<typeof assembleDossier>),
    ).toThrow(DossierAssemblyIncompleteError);

    const validDossier = assembleDossier(createValidDossierInput());
    const badDisclaimer = {
      ...validDossier,
      disclaimer: 'Custom disclaimer without required text',
    };
    expect(() => projectDossierFreePreview(badDisclaimer)).toThrow(
      DossierAssemblyInconsistentError,
    );
  });
});
