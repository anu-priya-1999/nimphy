import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ApiProblemError } from '../api/errors';
import { validateSaveRevisionBodyResult } from './shared-validation';
import { validateSaveRevisionBody } from './validation';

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
});
