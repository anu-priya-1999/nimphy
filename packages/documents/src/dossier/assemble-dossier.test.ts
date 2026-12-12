import { SCENARIO_DISCLAIMER_TEXT } from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import {
  DossierAssemblyIncompleteError,
  DossierAssemblyInconsistentError,
  UnsupportedDossierSchemaError,
} from '../errors/document-error';
import { assembleDossier } from './assemble-dossier';
import {
  TEST_OTHER_REVISION_ID,
  TEST_OTHER_RUN_ID,
  createValidDossierInput,
} from './test-fixtures';
import { DOSSIER_SCHEMA_VERSION, DOSSIER_SECTION_IDS } from './types';

describe('assembleDossier', () => {
  it('assembles a complete valid source snapshot into a frozen DossierDocument', () => {
    const input = createValidDossierInput();
    const dossier = assembleDossier(input);

    expect(dossier.schemaVersion).toBe(DOSSIER_SCHEMA_VERSION);
    expect(dossier.identity.runId).toBe(input.run.runId);
    expect(dossier.identity.revisionId).toBe(input.run.revisionId);
    expect(dossier.identity.caseId).toBe(input.businessCase.caseId);
    expect(dossier.businessCase.title).toBe(input.businessCase.title);
    expect(dossier.ruleRef.packKey).toBe('TEST_PAPERBACK_US');
    expect(dossier.scenarios.base.netContribution.amountMinor).toBe(449400);
    expect(dossier.scenarios.base.netContribution.formatted).toBe('4494.00 USD');
    expect(dossier.breakEven.reachable).toBe(true);
    expect(dossier.sensitivity.rankedDrivers.map((d) => d.driver)).toEqual(['listPrice', 'units']);
    expect(dossier.missingEvidence).toEqual(['scenarios.high.units']);
    expect(dossier.disclaimer).toContain(SCENARIO_DISCLAIMER_TEXT);
    expect(dossier.presentation.sectionOrder).toEqual(DOSSIER_SECTION_IDS);
    expect(Object.isFrozen(dossier)).toBe(true);
    expect(Object.isFrozen(dossier.scenarios.base)).toBe(true);
    expect(Object.isFrozen(dossier.memo?.content)).toBe(true);
  });

  it('rejects unsupported dossier schema versions', () => {
    const input = createValidDossierInput();
    expect(() =>
      assembleDossier({
        ...input,
        schemaVersion: '9.9.9',
      }),
    ).toThrow(UnsupportedDossierSchemaError);
  });

  it('fails closed on explicit null for optional schemaVersion and evidenceItems while preserving undefined defaults', () => {
    const nullSchema = createValidDossierInput();
    expect(() =>
      assembleDossier({
        ...nullSchema,
        schemaVersion: null as unknown as string,
      }),
    ).toThrow(UnsupportedDossierSchemaError);

    const nullEvidence = createValidDossierInput();
    expect(() =>
      assembleDossier({
        ...nullEvidence,
        evidenceItems: null as unknown as typeof nullEvidence.evidenceItems,
      }),
    ).toThrow(DossierAssemblyIncompleteError);

    const omittedOptionals = createValidDossierInput();
    delete omittedOptionals.schemaVersion;
    delete omittedOptionals.evidenceItems;
    const assembled = assembleDossier(omittedOptionals);
    expect(assembled.schemaVersion).toBe(DOSSIER_SCHEMA_VERSION);
    expect(assembled.evidenceItems).toEqual([]);
  });

  it('rejects missing or malformed required data', () => {
    const badTitle = createValidDossierInput();
    badTitle.businessCase = { ...badTitle.businessCase, title: '   ' };
    expect(() => assembleDossier(badTitle)).toThrow(DossierAssemblyIncompleteError);

    const badUuid = createValidDossierInput();
    badUuid.run = { ...badUuid.run, runId: 'not-a-uuid' };
    expect(() => assembleDossier(badUuid)).toThrow(DossierAssemblyIncompleteError);

    const badMoney = createValidDossierInput();
    badMoney.run.scenarios.base.netContribution = {
      amountMinor: 12.34,
      currency: 'USD',
    };
    expect(() => assembleDossier(badMoney)).toThrow(DossierAssemblyIncompleteError);
  });

  it('rejects memo associated with a different calculation run', () => {
    const input = createValidDossierInput();
    input.memo = {
      ...input.memo,
      runId: TEST_OTHER_RUN_ID,
    };

    expect(() => assembleDossier(input)).toThrow(DossierAssemblyInconsistentError);
  });

  it('rejects mixing data from different revisions', () => {
    const caseMismatch = createValidDossierInput();
    caseMismatch.businessCase = {
      ...caseMismatch.businessCase,
      revisionId: TEST_OTHER_REVISION_ID,
    };
    expect(() => assembleDossier(caseMismatch)).toThrow(DossierAssemblyInconsistentError);

    const memoMismatch = createValidDossierInput();
    memoMismatch.memo = {
      ...memoMismatch.memo,
      revisionId: TEST_OTHER_REVISION_ID,
    };
    expect(() => assembleDossier(memoMismatch)).toThrow(DossierAssemblyInconsistentError);

    const evidenceMismatch = createValidDossierInput();
    evidenceMismatch.evidenceItems = [
      {
        ...evidenceMismatch.evidenceItems![0]!,
        revisionId: TEST_OTHER_REVISION_ID,
      },
    ];
    expect(() => assembleDossier(evidenceMismatch)).toThrow(DossierAssemblyInconsistentError);
  });

  it('preserves unreachable break-even status and reason', () => {
    const input = createValidDossierInput();
    input.run = {
      ...input.run,
      breakEven: {
        reachable: false,
        unreachableReason: 'NEGATIVE_CONTRIBUTION',
        fixedCost: { amountMinor: 200000, currency: 'USD', formatted: '2000.00 USD' },
        unitContribution: { amountMinor: -120, currency: 'USD', formatted: '-1.20 USD' },
      },
    };

    const dossier = assembleDossier(input);
    expect(dossier.breakEven.reachable).toBe(false);
    if (!dossier.breakEven.reachable) {
      expect(dossier.breakEven.unreachableReason).toBe('NEGATIVE_CONTRIBUTION');
      expect(dossier.breakEven.unitContribution?.amountMinor).toBe(-120);
    }
  });

  it('preserves unitContribution: null without fabricating zero and rejects undefined', () => {
    const input = createValidDossierInput();
    input.run = {
      ...input.run,
      breakEven: {
        reachable: false,
        unreachableReason: 'ZERO_CONTRIBUTION',
        fixedCost: { amountMinor: 200000, currency: 'USD', formatted: '2000.00 USD' },
        unitContribution: null,
      },
    };

    const dossier = assembleDossier(input);
    expect(dossier.breakEven.reachable).toBe(false);
    expect(dossier.breakEven.unitContribution).toBeNull();

    const missingUnitContribution = createValidDossierInput();
    missingUnitContribution.run = {
      ...missingUnitContribution.run,
      breakEven: {
        reachable: false,
        unreachableReason: 'ZERO_CONTRIBUTION',
        fixedCost: { amountMinor: 200000, currency: 'USD', formatted: '2000.00 USD' },
        // @ts-expect-error testing runtime rejection of undefined unitContribution
        unitContribution: undefined,
      },
    };
    expect(() => assembleDossier(missingUnitContribution)).toThrow(DossierAssemblyIncompleteError);
  });

  it('preserves missing-evidence disclosures and rejects omission', () => {
    const input = createValidDossierInput();
    const dossier = assembleDossier(input);
    expect(dossier.missingEvidence).toEqual(['scenarios.high.units']);

    const emptyMissing = createValidDossierInput();
    emptyMissing.run = { ...emptyMissing.run, missingEvidence: [] };
    expect(assembleDossier(emptyMissing).missingEvidence).toEqual([]);

    const omittedMissing = createValidDossierInput();
    // @ts-expect-error testing runtime boundary rejection of omitted missingEvidence
    delete omittedMissing.run.missingEvidence;
    expect(() => assembleDossier(omittedMissing)).toThrow(DossierAssemblyIncompleteError);
  });

  it('preserves provenance deterministically and extracts estimates/assumptions', () => {
    const input = createValidDossierInput();
    const dossier = assembleDossier(input);

    // Deterministically sorted by field name
    expect(dossier.provenance).toEqual([
      { field: 'fixedCosts[0]', provenance: 'assumption' },
      { field: 'listPrice', provenance: 'user_input' },
      { field: 'scenarios.base.units', provenance: 'estimate' },
    ]);
    expect(dossier.estimatesAndAssumptions).toEqual([
      { field: 'fixedCosts[0]', provenance: 'assumption' },
      { field: 'scenarios.base.units', provenance: 'estimate' },
    ]);
  });

  it('preserves uncertainties and rejects removed or altered disclaimers', () => {
    const input = createValidDossierInput();
    const dossier = assembleDossier(input);
    expect(dossier.uncertainties).toEqual(input.memo.content.uncertainties);
    expect(dossier.disclaimer).toContain(SCENARIO_DISCLAIMER_TEXT);

    const badDisclaimer = createValidDossierInput();
    badDisclaimer.run = { ...badDisclaimer.run, disclaimer: 'Guaranteed profit!' };
    expect(() => assembleDossier(badDisclaimer)).toThrow(DossierAssemblyInconsistentError);
  });

  it('does not mutate caller-owned objects and isolates assembled state from later input mutation', () => {
    const input = createValidDossierInput();
    const snapshotBefore = JSON.stringify(input);

    const dossier = assembleDossier(input);
    expect(JSON.stringify(input)).toBe(snapshotBefore);

    // Mutate caller input after assembly
    (input.run.missingEvidence as string[]).push('injected.field');
    (input.memo.content.uncertainties as string[]).push('injected uncertainty');
    (input.run.trace as Record<string, unknown>).tampered = true;

    expect(dossier.missingEvidence).toEqual(['scenarios.high.units']);
    expect(dossier.uncertainties).toEqual([
      'Unit volume in scenarios.base.units is an estimate and may vary.',
    ]);
    expect(dossier.trace).toEqual({
      baseUnits: 1000,
      engineVersion: '0.1.0',
    });
  });

  it('preserves server-provided sensitivity ranking order and rejects out-of-order ranks', () => {
    const input = createValidDossierInput();
    const dossier = assembleDossier(input);
    expect(dossier.sensitivity.rankedDrivers.map((d) => d.rank)).toEqual([1, 2]);

    const badOrder = createValidDossierInput();
    badOrder.run.sensitivity = {
      rankingMetric: 'impactScore',
      rankedDrivers: [
        badOrder.run.sensitivity.rankedDrivers[1]!,
        badOrder.run.sensitivity.rankedDrivers[0]!,
      ],
    };
    expect(() => assembleDossier(badOrder)).toThrow(DossierAssemblyInconsistentError);
  });
});
