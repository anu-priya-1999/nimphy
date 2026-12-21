import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ApiProblemError } from '../api/errors';
import {
  computeMissingEvidenceFields,
  getEvidenceTargetFields,
  validateAttachEvidenceBodyResult,
  validateSaveRevisionBodyResult,
} from './shared-validation';
import { validateAttachEvidenceBody, validateSaveRevisionBody } from './validation';

function validPayload() {
  return {
    inputsSchemaVersion: 1,
    inputs: {
      marketplace: 'Amazon KDP US',
      format: 'paperback',
      pageCount: 320,
      listPrice: {
        value: { amountMinor: 1499, currency: 'USD' },
        provenance: 'user_input',
        evidenceRefs: ['ev-1'],
      },
      unitProductionCost: {
        value: { amountMinor: 450, currency: 'USD' },
        provenance: 'estimate',
      },
      fixedCosts: [
        {
          label: 'Editing',
          value: { amountMinor: 90000, currency: 'USD' },
          provenance: 'official_fact',
          evidenceRefs: ['ev-2'],
        },
      ],
      scenarios: {
        low: { units: 100, listPriceMinor: 1299, costVariancePercent: '10' },
        base: { units: 400, listPriceMinor: 1499, costVariancePercent: '0' },
        high: { units: 1200, listPriceMinor: 1799, costVariancePercent: '-10' },
      },
    },
  };
}

describe('Client/Server Validation Parity', () => {
  it('shared-validation.ts has no Node, Next.js server, or persistence imports', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web/lib/cases/shared-validation.ts'),
      'utf8',
    );
    expect(source).not.toMatch(/from\s+['"]node:/);
    expect(source).not.toMatch(/from\s+['"]next\/server['"]/);
    expect(source).not.toMatch(/from\s+['"]@nimphy\/persistence['"]/);
    expect(source).not.toMatch(/from\s+['"]\.\.\/api\/errors['"]/);
  });

  it('produces identical accepted DTOs on client and server', () => {
    const payload = validPayload();
    const clientResult = validateSaveRevisionBodyResult(payload);
    expect(clientResult.ok).toBe(true);
    const serverResult = validateSaveRevisionBody(payload);
    if (clientResult.ok) {
      expect(clientResult.value).toEqual(serverResult);
    }
  });

  it('produces identical field validation issues for invalid payloads', () => {
    const cases: Array<Record<string, unknown>> = [
      // Unknown field
      {
        ...validPayload(),
        extra: true,
      },
      // Format-specific pageCount on ebook
      {
        inputsSchemaVersion: 1,
        inputs: {
          ...validPayload().inputs,
          format: 'ebook',
          pageCount: 250,
        },
      },
      // Currency mismatch
      {
        inputsSchemaVersion: 1,
        inputs: {
          ...validPayload().inputs,
          unitProductionCost: {
            value: { amountMinor: 450, currency: 'EUR' },
            provenance: 'estimate',
          },
        },
      },
      // Invalid provenance
      {
        inputsSchemaVersion: 1,
        inputs: {
          ...validPayload().inputs,
          listPrice: {
            value: { amountMinor: 1499, currency: 'USD' },
            provenance: 'invalid_prov',
          },
        },
      },
      // Cost variance below -100
      {
        inputsSchemaVersion: 1,
        inputs: {
          ...validPayload().inputs,
          scenarios: {
            ...validPayload().inputs.scenarios,
            low: { units: 100, listPriceMinor: 1299, costVariancePercent: '-100.1' },
          },
        },
      },
    ];

    for (const testCase of cases) {
      const clientResult = validateSaveRevisionBodyResult(testCase);
      expect(clientResult.ok).toBe(false);

      let caught: unknown;
      try {
        validateSaveRevisionBody(testCase);
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(ApiProblemError);
      if (!clientResult.ok && caught instanceof ApiProblemError) {
        expect(caught.errors).toEqual(clientResult.issues);
      }
    }
  });

  it('validates attachEvidence payloads identically on client and server', () => {
    const validBodies: Record<string, unknown>[] = [
      {
        provenance: 'official_fact',
        kind: 'url',
        summary: 'Verified KDP royalty rate card.',
      },
      {
        fieldPath: 'listPrice',
        provenance: 'estimate',
        kind: 'quote',
        summary: '  Comparable paperback titles sell between $14.99 and $16.99.  ',
        sourceRef: 'https://example.com/benchmark',
        capturedAt: '2026-11-30',
      },
    ];

    for (const body of validBodies) {
      const clientResult = validateAttachEvidenceBodyResult(body);
      expect(clientResult.ok).toBe(true);
      const serverResult = validateAttachEvidenceBody(body);
      if (clientResult.ok) {
        expect(clientResult.value).toEqual(serverResult);
      }
    }

    const invalidBodies: Record<string, unknown>[] = [
      {
        provenance: 'bad_prov',
        kind: 'note',
        summary: 'Valid summary',
      },
      {
        provenance: 'user_input',
        kind: 'video',
        summary: 'Valid summary',
      },
      {
        provenance: 'user_input',
        kind: 'note',
        summary: '   ',
      },
      {
        provenance: 'user_input',
        kind: 'note',
        summary: 'Valid summary',
        capturedAt: '2026-02-30',
      },
      {
        provenance: 'user_input',
        kind: 'note',
        summary: 'Valid summary',
        unexpectedField: true,
      },
    ];

    for (const body of invalidBodies) {
      const clientResult = validateAttachEvidenceBodyResult(body);
      expect(clientResult.ok).toBe(false);

      let caught: unknown;
      try {
        validateAttachEvidenceBody(body);
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(ApiProblemError);
      if (!clientResult.ok && caught instanceof ApiProblemError) {
        expect(caught.errors).toEqual(clientResult.issues);
      }
    }
  });

  it('computes missing evidence across immutable revision evidenceRefs and attached evidenceItems', () => {
    const base = validateSaveRevisionBody(validPayload()).inputs;
    // listPrice has evidenceRefs: ['ev-1'], unitProductionCost has none, fixedCosts[0] has evidenceRefs: ['ev-2']
    expect(computeMissingEvidenceFields(base, [])).toEqual(['unitProductionCost']);

    // General evidence (fieldPath: null) does not satisfy field-specific missing evidence
    expect(computeMissingEvidenceFields(base, [{ fieldPath: null }])).toEqual([
      'unitProductionCost',
    ]);

    // Attaching evidence for unitProductionCost resolves it without mutating base inputs
    expect(computeMissingEvidenceFields(base, [{ fieldPath: 'unitProductionCost' }])).toEqual([]);

    // When revision has no evidenceRefs at all, all three fields are missing until attached
    const noRefsInputs = {
      ...base,
      listPrice: { value: base.listPrice.value, provenance: base.listPrice.provenance },
      fixedCosts: [
        {
          label: 'Editing',
          value: { amountMinor: 90000, currency: 'USD' as const },
          provenance: 'official_fact' as const,
        },
      ],
    };
    expect(computeMissingEvidenceFields(noRefsInputs, [])).toEqual([
      'listPrice',
      'unitProductionCost',
      'fixedCosts[0]',
    ]);
    expect(
      computeMissingEvidenceFields(noRefsInputs, [
        { fieldPath: 'listPrice' },
        { fieldPath: 'fixedCosts[0]' },
      ]),
    ).toEqual(['unitProductionCost']);

    expect(getEvidenceTargetFields(base).map((f) => f.fieldPath)).toEqual([
      'listPrice',
      'unitProductionCost',
      'fixedCosts[0]',
    ]);
  });

  it('validates v2 payloads, rejects unsupported versions/unknown fields/mismatches, and tracks v2 evidence fields', () => {
    const validV2 = {
      inputsSchemaVersion: 2,
      inputs: {
        marketplace: 'Amazon KDP US',
        format: 'paperback',
        pageCount: 320,
        listPrice: {
          value: { amountMinor: 1499, currency: 'USD' },
          provenance: 'user_input',
          evidenceRefs: ['ev-1'],
        },
        platformCostOverride: {
          value: { amountMinor: 450, currency: 'USD' },
          provenance: 'estimate',
        },
        additionalUnitCosts: [
          {
            label: 'Fulfillment fee',
            value: { amountMinor: 120, currency: 'USD' },
            provenance: 'official_fact',
            evidenceRefs: ['ev-2'],
          },
          {
            label: 'Packaging',
            value: { amountMinor: 0, currency: 'USD' },
            provenance: 'assumption',
          },
        ],
        fixedCosts: [
          {
            label: 'Editing',
            value: { amountMinor: 90000, currency: 'USD' },
            provenance: 'official_fact',
          },
        ],
        scenarios: {
          low: { units: 100, listPriceMinor: 1299, costVariancePercent: '10' },
          base: { units: 400, listPriceMinor: 1499, costVariancePercent: '0' },
          high: { units: 1200, listPriceMinor: 1799, costVariancePercent: '-10' },
        },
      },
    };

    const okRes = validateSaveRevisionBodyResult(validV2);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.value.inputsSchemaVersion).toBe(2);
      expect(computeMissingEvidenceFields(okRes.value.inputs, [])).toEqual([
        'platformCostOverride',
        'additionalUnitCosts[1]',
        'fixedCosts[0]',
      ]);
      expect(getEvidenceTargetFields(okRes.value.inputs).map((f) => f.fieldPath)).toEqual([
        'listPrice',
        'platformCostOverride',
        'additionalUnitCosts[0]',
        'additionalUnitCosts[1]',
        'fixedCosts[0]',
      ]);
    }

    // Unsupported version
    const badVersion = validateSaveRevisionBodyResult({ ...validV2, inputsSchemaVersion: 3 });
    expect(badVersion.ok).toBe(false);

    // Rejects v1 field in v2 and v2 field in v1
    const v1FieldInV2 = validateSaveRevisionBodyResult({
      inputsSchemaVersion: 2,
      inputs: { ...validV2.inputs, unitProductionCost: validV2.inputs.platformCostOverride },
    });
    expect(v1FieldInV2.ok).toBe(false);

    const v2FieldInV1 = validateSaveRevisionBodyResult({
      inputsSchemaVersion: 1,
      inputs: { ...validPayload().inputs, additionalUnitCosts: [] },
    });
    expect(v2FieldInV1.ok).toBe(false);

    // Negative amount, invalid label, currency mismatch, > 100 rows
    const badAmount = validateSaveRevisionBodyResult({
      inputsSchemaVersion: 2,
      inputs: {
        ...validV2.inputs,
        platformCostOverride: {
          value: { amountMinor: -1, currency: 'USD' },
          provenance: 'estimate',
        },
      },
    });
    expect(badAmount.ok).toBe(false);

    const badCurrency = validateSaveRevisionBodyResult({
      inputsSchemaVersion: 2,
      inputs: {
        ...validV2.inputs,
        additionalUnitCosts: [
          {
            label: 'Fee',
            value: { amountMinor: 100, currency: 'EUR' },
            provenance: 'estimate',
          },
        ],
      },
    });
    expect(badCurrency.ok).toBe(false);

    const badLabel = validateSaveRevisionBodyResult({
      inputsSchemaVersion: 2,
      inputs: {
        ...validV2.inputs,
        additionalUnitCosts: [
          {
            label: '   ',
            value: { amountMinor: 100, currency: 'USD' },
            provenance: 'estimate',
          },
        ],
      },
    });
    expect(badLabel.ok).toBe(false);

    const tooManyRows = validateSaveRevisionBodyResult({
      inputsSchemaVersion: 2,
      inputs: {
        ...validV2.inputs,
        additionalUnitCosts: Array.from({ length: 101 }, (_, i) => ({
          label: `Cost ${i}`,
          value: { amountMinor: 10, currency: 'USD' },
          provenance: 'estimate',
        })),
      },
    });
    expect(tooManyRows.ok).toBe(false);
  });
});
