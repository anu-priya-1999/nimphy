import {
  parsePlatformId,
  parseRouteId,
  parseRulePackId,
  parseSourceId,
  parseTerritoryCode,
} from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import { computeRulePackContentHash } from '../hashing/content-hash';
import { selectRulePackV2 } from '../loader/v2-selector';
import { RulePackNotFoundError } from '../errors/rule-pack-error';
import {
  RULE_PACK_V2_LIMITS,
  type RulePackContentV2,
  type RulePackV2,
  measureAstComplexity,
  parseRulePackV2,
  safeParseRulePackV2,
  validateRulePackContentV2,
  validateRulePackV2,
} from './index';

function buildValidV2Pack(overrides: Partial<RulePackV2> = {}): RulePackV2 {
  const platformId = parsePlatformId('synthetic_kdp');
  const routeId = parseRouteId('synthetic_direct_us');
  const territory = parseTerritoryCode('US');
  const content: RulePackContentV2 = {
    schemaVersion: 2,
    coverage: {
      platformId,
      routeId,
      territory,
      format: 'ebook',
      currency: 'USD',
      variantKey: 'default',
      businessModel: 'retail_sale',
      contractualEligibility: 'public_standard',
    },
    route: {
      routeId,
      hopChain: [platformId],
      feeBasis: 'of_retail_list',
    },
    rounding: { mode: 'round_half_up', point: 'per_unit' },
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
      minListPriceMinor: 299,
      maxListPriceMinor: 999,
      minPages: null,
      maxPages: null,
    },
  };
  const finalContent = overrides.content ?? content;
  return {
    id: parseRulePackId('11111111-1111-4111-8111-111111111111'),
    schemaVersion: 2,
    packKey: 'TEST_V2_EBOOK_US',
    version: '1.0.0',
    platformId,
    routeId,
    territory,
    format: 'ebook',
    currency: 'USD',
    variantKey: 'default',
    businessModel: 'retail_sale',
    coverageStatus: 'production_supported',
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    status: 'published',
    sourceId: parseSourceId('22222222-2222-4222-8222-222222222222'),
    sourceRef: 'https://example.com/synthetic-test',
    sourceRetrievedAt: '2026-12-31',
    supersedesPackId: null,
    contentHash: computeRulePackContentHash(finalContent),
    content: finalContent,
    ...overrides,
  };
}

describe('Rule Pack v2 Schema, Validator & Selector', () => {
  it('validates a well-formed RulePackV2 and computes matching RFC 8785 hash', () => {
    const pack = buildValidV2Pack();
    const res = validateRulePackV2(pack);
    expect(res.valid).toBe(true);
    expect(res.issues).toEqual([]);
    expect(() => parseRulePackV2(pack)).not.toThrow();
  });

  it('rejects arbitrary code/eval/expression fields', () => {
    const pack = buildValidV2Pack();
    const bad = { ...pack.content, expression: 'listPrice * 0.7' };
    const res = validateRulePackContentV2(bad);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === 'FORBIDDEN_CODE_FIELD')).toBe(true);
  });

  it('rejects cyclic distribution routes and excessive hops (> 4)', () => {
    const pack = buildValidV2Pack();
    const cyclic = {
      ...pack.content,
      route: {
        ...pack.content.route,
        hopChain: [parsePlatformId('a'), parsePlatformId('b'), parsePlatformId('a')],
      },
    };
    const cyclicRes = validateRulePackContentV2(cyclic);
    expect(cyclicRes.valid).toBe(false);
    expect(cyclicRes.issues.some((i) => i.code === 'ROUTE_CYCLE_DETECTED')).toBe(true);

    const tooManyHops = {
      ...pack.content,
      route: {
        ...pack.content.route,
        hopChain: ['a', 'b', 'c', 'd', 'e'].map((x) => parsePlatformId(x)),
      },
    };
    const hopRes = validateRulePackContentV2(tooManyHops);
    expect(hopRes.valid).toBe(false);
    expect(hopRes.issues.some((i) => i.code === 'ROUTE_HOP_LIMIT_EXCEEDED')).toBe(true);
  });

  it('rejects overlapping piecewise print brackets and > 16 brackets', () => {
    const pack = buildValidV2Pack();
    const overlapping: RulePackContentV2 = {
      ...pack.content,
      printCostFormula: {
        kind: 'piecewise_brackets',
        brackets: [
          { minPages: 24, maxPages: 110, formula: { kind: 'flat', fixedCostDecimal: '230' } },
          {
            minPages: 110,
            maxPages: 828,
            formula: { kind: 'linear', fixedCostDecimal: '100', perPageCostDecimal: '1.2' },
          },
        ],
      },
    };
    const res = validateRulePackContentV2(overlapping);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === 'OVERLAPPING_BRACKETS')).toBe(true);

    const tooManyBrackets: RulePackContentV2 = {
      ...pack.content,
      printCostFormula: {
        kind: 'piecewise_brackets',
        brackets: Array.from(
          { length: RULE_PACK_V2_LIMITS.MAX_BRACKETS_OR_TIERS + 1 },
          (_, idx) => ({
            minPages: idx * 10 + 1,
            maxPages: idx * 10 + 10,
            formula: { kind: 'flat' as const, fixedCostDecimal: '100' },
          }),
        ),
      },
    };
    const res2 = validateRulePackContentV2(tooManyBrackets);
    expect(res2.valid).toBe(false);
    expect(res2.issues.some((i) => i.code === 'BRACKET_LIMIT_EXCEEDED')).toBe(true);
  });

  it('rejects decimal strings exceeding 50 characters', () => {
    const pack = buildValidV2Pack();
    const bad: RulePackContentV2 = {
      ...pack.content,
      royaltyFormula: {
        kind: 'direct_print_royalty',
        rateDecimal: `0.${'7'.repeat(55)}`,
        calculationBasis: 'of_tax_excluded_list',
      },
    };
    const res = validateRulePackContentV2(bad);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === 'INVALID_DECIMAL')).toBe(true);
  });

  it('selectRulePackV2 fails closed on pending_verification and preserves historical SemVer applicability', () => {
    const v1 = buildValidV2Pack({
      version: '1.0.0',
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-06-30',
    });
    const v2Pending = buildValidV2Pack({
      id: parseRulePackId('33333333-3333-4333-8333-333333333333'),
      version: '2.0.0',
      effectiveFrom: '2026-07-01',
      effectiveTo: null,
      coverageStatus: 'pending_verification',
    });

    // Historical asOf selects v1.0.0 cleanly even though v2.0.0 exists
    const selectedHistorical = selectRulePackV2([v1, v2Pending], {
      platformId: v1.platformId,
      territory: v1.territory,
      format: v1.format,
      currency: v1.currency,
      asOf: '2026-03-15',
    });
    expect(selectedHistorical.version).toBe('1.0.0');

    // Current asOf under pending_verification fails closed
    expect(() =>
      selectRulePackV2([v1, v2Pending], {
        platformId: v1.platformId,
        territory: v1.territory,
        format: v1.format,
        currency: v1.currency,
        asOf: '2026-07-15',
      }),
    ).toThrow(RulePackNotFoundError);
  });

  it('validates all royalty formula families, print cost formulas, tiers, and delivery formulas', () => {
    const base = buildValidV2Pack().content;

    const validVariants: RulePackContentV2[] = [
      {
        ...base,
        royaltyFormula: {
          kind: 'direct_print_royalty',
          rateDecimal: '0.60',
          calculationBasis: 'of_tax_excluded_list',
        },
        printCostFormula: {
          kind: 'linear',
          fixedCostDecimal: '100',
          perPageCostDecimal: '1.2',
          pageThreshold: 24,
        },
        deliveryCostFormula: { kind: 'none' },
      },
      {
        ...base,
        royaltyFormula: {
          kind: 'wholesale_publisher_compensation',
          wholesaleDiscountRateDecimal: '0.55',
          marketAccessFeeRateDecimal: '0.01875',
          calculationBasis: 'of_tax_excluded_list',
        },
        printCostFormula: { kind: 'quote_required', reason: 'Custom offset quote' },
      },
      {
        ...base,
        royaltyFormula: {
          kind: 'net_profit_split',
          channelFeeRateDecimal: '0.50',
          creatorShareRateDecimal: '0.80',
          calculationBasis: 'of_gross_profit',
        },
      },
      {
        ...base,
        royaltyFormula: {
          kind: 'aggregator_pass_through',
          feeBasis: 'of_downstream_net',
          authorShareRateDecimal: '0.90',
          fixedMonthlyOverheadMinor: 0,
        },
      },
      {
        ...base,
        royaltyFormula: {
          kind: 'pool_consumption_share',
          estimatedRatePerUnitDecimal: '0.0045',
          unitLabel: 'kenp_page',
          calculationBasis: 'per_consumption_unit',
        },
      },
      {
        ...base,
        royaltyFormula: {
          kind: 'library_lending',
          model: 'cpc',
          rateDecimal: '0.50',
          cpcDivisor: 10,
          calculationBasis: 'of_retail_list',
        },
        royaltyTiers: [
          {
            tierId: 'std',
            name: 'Standard Tier',
            minPriceMinor: 0,
            maxPriceMinor: 999,
            formula: {
              kind: 'direct_retail_rate',
              rateDecimal: '0.70',
              calculationBasis: 'of_tax_excluded_list',
              deliveryDeductionFactorDecimal: '0.70',
            },
          },
        ],
      },
    ];

    for (const variant of validVariants) {
      const res = validateRulePackContentV2(variant);
      expect(res.valid).toBe(true);
      expect(measureAstComplexity(variant).nodes).toBeGreaterThan(0);
    }
  });

  it('rejects malformed royalty formulas, print cost specs, tiers, delivery, tax, and eligibility', () => {
    const base = buildValidV2Pack().content;

    expect(validateRulePackContentV2(null).valid).toBe(false);
    expect(validateRulePackContentV2({ ...base, schemaVersion: 1 }).valid).toBe(false);
    expect(validateRulePackContentV2({ ...base, royaltyFormula: null }).valid).toBe(false);
    expect(
      validateRulePackContentV2({ ...base, royaltyFormula: { kind: 'unknown_kind' } }).valid,
    ).toBe(false);

    // Invalid fields across formula kinds
    const badFormulas: unknown[] = [
      {
        kind: 'direct_retail_rate',
        rateDecimal: '-0.1',
        calculationBasis: 'bad',
        deliveryDeductionFactorDecimal: 'bad',
      },
      {
        kind: 'direct_print_royalty',
        rateDecimal: 'bad',
        calculationBasis: 'bad',
      },
      {
        kind: 'wholesale_publisher_compensation',
        wholesaleDiscountRateDecimal: 'bad',
        marketAccessFeeRateDecimal: 'bad',
        calculationBasis: 'bad',
      },
      {
        kind: 'net_profit_split',
        channelFeeRateDecimal: 'bad',
        creatorShareRateDecimal: 'bad',
        calculationBasis: 'bad',
      },
      {
        kind: 'aggregator_pass_through',
        feeBasis: 'bad',
        authorShareRateDecimal: 'bad',
        fixedMonthlyOverheadMinor: -1,
      },
      {
        kind: 'pool_consumption_share',
        estimatedRatePerUnitDecimal: 'bad',
        unitLabel: 'bad_unit',
        calculationBasis: 'bad',
      },
      {
        kind: 'library_lending',
        model: 'bad',
        rateDecimal: 'bad',
        cpcDivisor: 0,
        calculationBasis: 'bad',
      },
    ];
    for (const rf of badFormulas) {
      expect(validateRulePackContentV2({ ...base, royaltyFormula: rf }).valid).toBe(false);
    }

    // Invalid printCostFormula variants
    const badPrintSpecs: unknown[] = [
      null,
      { kind: 'unknown_print' },
      { kind: 'flat', fixedCostDecimal: '-1' },
      { kind: 'linear', fixedCostDecimal: 'bad', perPageCostDecimal: 'bad', pageThreshold: -5 },
      { kind: 'piecewise_brackets', brackets: [] },
      {
        kind: 'piecewise_brackets',
        brackets: [
          { minPages: -1, maxPages: 10, formula: { kind: 'flat', fixedCostDecimal: '100' } },
          { minPages: 20, maxPages: 10, formula: { kind: 'flat', fixedCostDecimal: '100' } },
        ],
      },
      { kind: 'quote_required', reason: '   ' },
    ];
    for (const pf of badPrintSpecs) {
      expect(validateRulePackContentV2({ ...base, printCostFormula: pf }).valid).toBe(false);
    }

    // Invalid delivery, tiers, tax, eligibility, coverage, route, rounding
    expect(validateRulePackContentV2({ ...base, deliveryCostFormula: { kind: 'bad' } }).valid).toBe(
      false,
    );
    expect(
      validateRulePackContentV2({
        ...base,
        deliveryCostFormula: { kind: 'per_mb', costPerMbDecimal: '-5' },
      }).valid,
    ).toBe(false);
    expect(validateRulePackContentV2({ ...base, royaltyTiers: [] }).valid).toBe(false);
    expect(
      validateRulePackContentV2({
        ...base,
        royaltyTiers: Array.from(
          { length: RULE_PACK_V2_LIMITS.MAX_BRACKETS_OR_TIERS + 1 },
          (_, i) => ({
            tierId: `t${i}`,
            minPriceMinor: 0,
            maxPriceMinor: 100,
            formula: base.royaltyFormula,
          }),
        ),
      }).valid,
    ).toBe(false);
    expect(
      validateRulePackContentV2({
        ...base,
        royaltyTiers: [
          { tierId: 't1', minPriceMinor: -1, maxPriceMinor: -5, formula: base.royaltyFormula },
        ],
      }).valid,
    ).toBe(false);
    expect(
      validateRulePackContentV2({
        ...base,
        taxAndDeductionPolicy: { vatHandling: 'bad', defaultVatRateDecimal: '-1' },
      }).valid,
    ).toBe(false);
    expect(
      validateRulePackContentV2({
        ...base,
        taxAndDeductionPolicy: { vatHandling: 'exclusive', returnsReserveRateDecimal: '-0.1' },
      }).valid,
    ).toBe(false);
    expect(validateRulePackContentV2({ ...base, eligibility: null }).valid).toBe(false);
    expect(
      validateRulePackContentV2({
        ...base,
        eligibility: {
          contractualEligibility: 'bad',
          requiresExclusivity: false,
          minListPriceMinor: -1,
          maxListPriceMinor: -2,
          minPages: null,
          maxPages: null,
        },
      }).valid,
    ).toBe(false);
    expect(validateRulePackContentV2({ ...base, coverage: null }).valid).toBe(false);
    expect(
      validateRulePackContentV2({
        ...base,
        coverage: {
          platformId: 'BAD!',
          routeId: 'BAD!',
          territory: 'bad',
          format: 'vinyl',
          currency: 'ZZZ',
          variantKey: '  ',
          businessModel: 'barter',
          contractualEligibility: 'bad',
        },
      }).valid,
    ).toBe(false);
    expect(validateRulePackContentV2({ ...base, route: null }).valid).toBe(false);
    expect(
      validateRulePackContentV2({
        ...base,
        route: { routeId: 'BAD!', hopChain: [], feeBasis: 'bad' },
      }).valid,
    ).toBe(false);
    expect(
      validateRulePackContentV2({
        ...base,
        route: { routeId: base.route.routeId, hopChain: ['BAD!'], feeBasis: 'of_retail_list' },
      }).valid,
    ).toBe(false);
    expect(validateRulePackContentV2({ ...base, rounding: null }).valid).toBe(false);
  });

  it('validates top-level RulePackV2 metadata and safeParseRulePackV2 / parseRulePackV2', () => {
    const valid = buildValidV2Pack();
    expect(safeParseRulePackV2(valid).success).toBe(true);

    expect(validateRulePackV2(null).valid).toBe(false);
    expect(safeParseRulePackV2(null).success).toBe(false);
    expect(() => parseRulePackV2(null)).toThrow();

    const invalidTopLevel = {
      ...valid,
      id: 'not-a-uuid',
      schemaVersion: 1,
      packKey: ' ',
      version: 'not-semver',
      platformId: 'BAD',
      routeId: 'BAD',
      territory: 'bad',
      format: 'bad',
      currency: 'bad',
      businessModel: 'bad',
      coverageStatus: 'bad',
      status: 'bad',
      effectiveFrom: '2026-13-45',
      effectiveTo: '2025-01-01',
      sourceId: 'bad',
      sourceRetrievedAt: 'bad',
      contentHash: 'sha256:0000',
    };
    const res = validateRulePackV2(invalidTopLevel);
    expect(res.valid).toBe(false);
    expect(res.issues.length).toBeGreaterThanOrEqual(15);

    const hashMismatch = buildValidV2Pack({ contentHash: `sha256:${'f'.repeat(64)}` });
    const hashRes = validateRulePackV2(hashMismatch);
    expect(hashRes.valid).toBe(false);
    expect(hashRes.issues.some((i) => i.code === 'CONTENT_HASH_MISMATCH')).toBe(true);

    const invertedDates = buildValidV2Pack({
      effectiveFrom: '2026-06-01',
      effectiveTo: '2026-05-01',
    });
    const dateRes = validateRulePackV2(invertedDates);
    expect(dateRes.valid).toBe(false);
    expect(dateRes.issues.some((i) => i.code === 'DATE_RANGE_INVALID')).toBe(true);
  });
});
