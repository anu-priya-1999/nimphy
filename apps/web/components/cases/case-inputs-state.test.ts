import { describe, expect, it } from 'vitest';
import {
  buildAndValidateSaveRevisionPayload,
  caseInputsReducer,
  createInitialCaseInputsState,
} from './case-inputs-state';

describe('caseInputsState v1 -> v2 compatibility and row evidence preservation', () => {
  it('adapts v1 unitProductionCost to platformCostOverride without mutating v1 and saves as v2', () => {
    const v1Raw = {
      marketplace: 'Amazon KDP US',
      format: 'paperback',
      pageCount: 250,
      listPrice: {
        value: { amountMinor: 1499, currency: 'USD' },
        provenance: 'user_input',
        evidenceRefs: ['ev-lp'],
      },
      unitProductionCost: {
        value: { amountMinor: 450, currency: 'USD' },
        provenance: 'estimate',
        evidenceRefs: ['ev-upc'],
      },
      fixedCosts: [
        {
          label: 'Editing',
          value: { amountMinor: 90000, currency: 'USD' },
          provenance: 'official_fact',
          evidenceRefs: ['ev-fc0'],
        },
      ],
      scenarios: {
        low: { units: 100, listPriceMinor: 1299 },
        base: { units: 400, listPriceMinor: 1499 },
        high: { units: 1200, listPriceMinor: 1799 },
      },
    };

    const state = createInitialCaseInputsState(v1Raw, 'en-US', 1);
    expect(state.platformCostOverride.amountText).toBe('4.50');
    expect(state.platformCostOverride.provenance).toBe('estimate');
    expect(state.platformCostOverride.evidenceRefs).toEqual(['ev-upc']);
    expect(state.additionalUnitCosts).toEqual([]);

    const result = buildAndValidateSaveRevisionPayload(state, 'en-US');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.inputsSchemaVersion).toBe(2);
      if (result.payload.inputsSchemaVersion === 2) {
        expect(result.payload.inputs.platformCostOverride).toEqual({
          value: { amountMinor: 450, currency: 'USD' },
          provenance: 'estimate',
          evidenceRefs: ['ev-upc'],
        });
        expect(result.payload.inputs.additionalUnitCosts).toEqual([]);
      }
    }
  });

  it('preserves evidenceRefs on remaining additionalUnitCosts rows when an earlier row is removed', () => {
    const v2Raw = {
      marketplace: 'Amazon KDP US',
      format: 'paperback',
      pageCount: 250,
      listPrice: {
        value: { amountMinor: 1499, currency: 'USD' },
        provenance: 'user_input',
      },
      additionalUnitCosts: [
        {
          label: 'Row A',
          value: { amountMinor: 100, currency: 'USD' },
          provenance: 'estimate',
          evidenceRefs: ['ev-row-a'],
        },
        {
          label: 'Row B',
          value: { amountMinor: 250, currency: 'USD' },
          provenance: 'official_fact',
          evidenceRefs: ['ev-row-b'],
        },
      ],
      fixedCosts: [],
      scenarios: {
        low: { units: 100, listPriceMinor: 1299 },
        base: { units: 400, listPriceMinor: 1499 },
        high: { units: 1200, listPriceMinor: 1799 },
      },
    };

    let state = createInitialCaseInputsState(v2Raw, 'en-US', 2);
    expect(state.additionalUnitCosts).toHaveLength(2);

    // Remove Row A (index 0); Row B must retain ev-row-b and never receive ev-row-a
    const rowAId = state.additionalUnitCosts[0]!.clientId;
    state = caseInputsReducer(state, { type: 'REMOVE_ADDITIONAL_UNIT_COST', clientId: rowAId });

    expect(state.additionalUnitCosts).toHaveLength(1);
    expect(state.additionalUnitCosts[0]!.label).toBe('Row B');
    expect(state.additionalUnitCosts[0]!.evidenceRefs).toEqual(['ev-row-b']);

    const built = buildAndValidateSaveRevisionPayload(state, 'en-US');
    expect(built.ok).toBe(true);
    if (built.ok && built.payload.inputsSchemaVersion === 2) {
      expect(built.payload.inputs.additionalUnitCosts).toEqual([
        {
          label: 'Row B',
          value: { amountMinor: 250, currency: 'USD' },
          provenance: 'official_fact',
          evidenceRefs: ['ev-row-b'],
        },
      ]);
    }
  });
});
