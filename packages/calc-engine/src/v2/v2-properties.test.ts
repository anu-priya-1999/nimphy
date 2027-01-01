import {
  type FxRateSnapshot,
  type PublishingCurrencyCode,
  parsePlatformId,
  parseRouteId,
  parseRulePackId,
  parseTerritoryCode,
} from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import { type CalcRulePackV2, type RoundingMode, evaluateV2Waterfall } from '../index';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ROUNDING_MODES: readonly RoundingMode[] = [
  'round_half_up',
  'round_half_even',
  'round_down',
  'round_up',
];

const CURRENCIES: readonly PublishingCurrencyCode[] = ['USD', 'EUR', 'JPY', 'BHD', 'INR'];

describe('Rule Pack v2 Property-Based Conservation & Determinism Tests', () => {
  it('verifies stage-by-stage conservation, FX conservation, and determinism across 100 PRNG cases', () => {
    const rand = mulberry32(20261231);

    for (let i = 0; i < 100; i++) {
      const pubCur = CURRENCIES[Math.floor(rand() * CURRENCIES.length)]!;
      const calcCur = CURRENCIES[Math.floor(rand() * CURRENCIES.length)]!;
      const mode = ROUNDING_MODES[Math.floor(rand() * ROUNDING_MODES.length)]!;
      const listPriceMinor = Math.floor(rand() * 50000) + 100;

      const platformId = parsePlatformId('prop_platform');
      const routeId = parseRouteId('prop_route');
      const territory = parseTerritoryCode('US');

      const pack: CalcRulePackV2 = {
        id: parseRulePackId('11111111-1111-4111-8111-111111111111'),
        schemaVersion: 2,
        packKey: 'TEST_PROP_V2',
        version: '1.0.0',
        platformId,
        routeId,
        territory,
        format: 'ebook',
        currency: pubCur,
        variantKey: 'default',
        businessModel: 'retail_sale',
        coverageStatus: 'production_supported',
        effectiveFrom: '2026-01-01',
        effectiveTo: null,
        contentHash: 'sha256:' + 'e'.repeat(64),
        content: {
          schemaVersion: 2,
          coverage: {
            platformId,
            routeId,
            territory,
            format: 'ebook',
            currency: pubCur,
            variantKey: 'default',
            businessModel: 'retail_sale',
            contractualEligibility: 'public_standard',
          },
          route: { routeId, hopChain: [platformId], feeBasis: 'of_retail_list' },
          rounding: { mode, point: 'per_unit' },
          royaltyFormula: {
            kind: 'direct_retail_rate',
            rateDecimal: '0.70',
            calculationBasis: 'of_tax_excluded_list',
            deliveryDeductionFactorDecimal: '0.70',
          },
          deliveryCostFormula: { kind: 'per_mb', costPerMbDecimal: '15' },
          taxAndDeductionPolicy: { vatHandling: 'none' },
          eligibility: {
            contractualEligibility: 'public_standard',
            requiresExclusivity: false,
            minListPriceMinor: 0,
            maxListPriceMinor: 1000000,
            minPages: null,
            maxPages: null,
          },
        },
      };

      const fxSnapshot: FxRateSnapshot | null =
        pubCur === calcCur
          ? null
          : {
              baseCurrency: pubCur,
              quoteCurrency: calcCur,
              rateDecimal: '1.25',
              source: 'prop_fx',
              provenance: 'official_fact',
              retrievedAt: '2026-06-01',
              effectiveFrom: '2026-06-01',
              effectiveTo: null,
            };

      const input = {
        listPriceMinor,
        publishingCurrency: pubCur,
        calculationCurrency: calcCur,
        format: 'ebook' as const,
        territory,
        asOfDate: '2026-06-01',
        fileSizeMb: '1.5',
        fxSnapshot,
      };

      const r1 = evaluateV2Waterfall(input, pack);
      const r2 = evaluateV2Waterfall(input, pack);

      expect(r1.stages.every((s) => s.conservationHolds)).toBe(true);
      expect(r1.netPublisherProceeds.currency).toBe(calcCur);
      expect(r1.netPublisherProceeds.amountMinor).toBe(r2.netPublisherProceeds.amountMinor);
      expect(r1.manifest.requestParamsHash).toBe(r2.manifest.requestParamsHash);
      expect(r1.opsUsed).toBe(r2.opsUsed);
    }
  });
});
