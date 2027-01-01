import {
  type ContractualAgreement,
  type ContractualAmendment,
  type FxRateSnapshot,
  parseAgreementId,
  parseAmendmentId,
  parsePlatformId,
  parseRouteId,
  parseRulePackId,
  parseTerritoryCode,
  parseUserId,
} from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import {
  CALC_ENGINE_V2_VERSION,
  CalcBudgetExceededError,
  CalcContractConflictError,
  CalcCurrencyMismatchError,
  CalcFormatMismatchError,
  CalcInputValidationError,
  CalcOverflowError,
  CalcUnsupportedCoverageError,
  type CalcRulePackContentV2,
  type CalcRulePackV2,
  EVALUATOR_BUDGET_LIMITS,
  NoMatchingRoyaltyTierError,
  RulePackIncompatibleError,
  evaluateV2Batch,
  evaluateV2Waterfall,
} from '../index';
import { BudgetedRationalContext } from './rational-budget';
import { Rational } from '../math/rational';

function makePack(
  partialContent: Partial<CalcRulePackContentV2>,
  overrides: Partial<CalcRulePackV2> = {},
): CalcRulePackV2 {
  const platformId = overrides.platformId ?? parsePlatformId('synthetic_platform');
  const routeId = overrides.routeId ?? parseRouteId('synthetic_route');
  const territory = overrides.territory ?? parseTerritoryCode('US');
  const format = overrides.format ?? 'ebook';
  const currency = overrides.currency ?? 'USD';
  const businessModel = overrides.businessModel ?? 'retail_sale';

  const content: CalcRulePackContentV2 = {
    schemaVersion: 2,
    coverage: {
      platformId,
      routeId,
      territory,
      format,
      currency,
      variantKey: 'default',
      businessModel,
      contractualEligibility: 'public_standard',
    },
    route: { routeId, hopChain: [platformId], feeBasis: 'of_retail_list' },
    rounding: { mode: 'round_half_up', point: 'per_unit' },
    royaltyFormula: {
      kind: 'direct_retail_rate',
      rateDecimal: '0.70',
      calculationBasis: 'of_tax_excluded_list',
      deliveryDeductionFactorDecimal: '0.70',
    },
    taxAndDeductionPolicy: { vatHandling: 'none' },
    eligibility: {
      contractualEligibility: 'public_standard',
      requiresExclusivity: false,
      minListPriceMinor: 0,
      maxListPriceMinor: 1000000,
      minPages: null,
      maxPages: null,
    },
    ...partialContent,
  };

  return {
    id: parseRulePackId('11111111-1111-4111-8111-111111111111'),
    schemaVersion: 2,
    packKey: 'TEST_V2_SYNTHETIC',
    version: '1.0.0',
    platformId,
    routeId,
    territory,
    format,
    currency,
    variantKey: 'default',
    businessModel,
    coverageStatus: 'production_supported',
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    contentHash: 'sha256:' + 'a'.repeat(64),
    content,
    ...overrides,
  };
}

describe('@nimphy/calc-engine v0.3.0 Waterfall, FX, Contracts & Budgets', () => {
  it('evaluates direct_retail_rate with 0.70 delivery deduction factor ($4.99, 2.0 MB -> $3.28)', () => {
    const pack = makePack({
      deliveryCostFormula: { kind: 'per_mb', costPerMbDecimal: '15' },
    });
    const res = evaluateV2Waterfall(
      {
        listPriceMinor: 499,
        publishingCurrency: 'USD',
        calculationCurrency: 'USD',
        format: 'ebook',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
        fileSizeMb: '2.0',
      },
      pack,
    );

    expect(res.engineVersion).toBe(CALC_ENGINE_V2_VERSION);
    expect(res.netPublisherProceeds.amountMinor).toBe(328);
    expect(res.roundingResidualDecimal).toBe('0.3');
    expect(res.valueKind).toBe('documented');
    expect(res.stages.every((s) => s.conservationHolds)).toBe(true);
  });

  it('evaluates direct_print_royalty with piecewise_brackets & fractional-cent per-page ($14.99, 200p -> $5.59)', () => {
    const pack = makePack(
      {
        royaltyFormula: {
          kind: 'direct_print_royalty',
          rateDecimal: '0.60',
          calculationBasis: 'of_tax_excluded_list',
        },
        printCostFormula: {
          kind: 'piecewise_brackets',
          brackets: [
            { minPages: 24, maxPages: 110, formula: { kind: 'flat', fixedCostDecimal: '230' } },
            {
              minPages: 111,
              maxPages: 828,
              formula: { kind: 'linear', fixedCostDecimal: '100', perPageCostDecimal: '1.2' },
            },
          ],
        },
      },
      { format: 'paperback' },
    );

    const res = evaluateV2Waterfall(
      {
        listPriceMinor: 1499,
        publishingCurrency: 'USD',
        calculationCurrency: 'USD',
        format: 'paperback',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
        pages: 200,
      },
      pack,
    );

    expect(res.productionOrDeliveryCosts.amountMinor).toBe(340);
    expect(res.netPublisherProceeds.amountMinor).toBe(559);
    expect(res.roundingResidualDecimal).toBe('0.4');
  });

  it('evaluates wholesale_publisher_compensation ($16.99, 55% discount, 1.875% MAF, $4.20 print -> $3.13)', () => {
    const pack = makePack(
      {
        royaltyFormula: {
          kind: 'wholesale_publisher_compensation',
          wholesaleDiscountRateDecimal: '0.55',
          marketAccessFeeRateDecimal: '0.01875',
          calculationBasis: 'of_tax_excluded_list',
        },
        printCostFormula: { kind: 'quote_required', reason: 'POD quote' },
      },
      { format: 'paperback', businessModel: 'wholesale_discount' },
    );

    const res = evaluateV2Waterfall(
      {
        listPriceMinor: 1699,
        publishingCurrency: 'USD',
        calculationCurrency: 'USD',
        format: 'paperback',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
        userPrintQuoteMinor: 420,
      },
      pack,
    );

    expect(res.wholesaleReceipts.amountMinor).toBe(765);
    expect(res.netPublisherProceeds.amountMinor).toBe(313);
    expect(res.stages.every((s) => s.conservationHolds)).toBe(true);
  });

  it('evaluates net_profit_split, aggregator_pass_through, pool_consumption_share (estimated), and library_lending', () => {
    // 1. net_profit_split: $20.00 list, 50% channel fee -> $10.00 receipts - $4.00 print = $6.00 gross profit * 80% = $4.80
    const splitPack = makePack(
      {
        royaltyFormula: {
          kind: 'net_profit_split',
          channelFeeRateDecimal: '0.50',
          creatorShareRateDecimal: '0.80',
          calculationBasis: 'of_gross_profit',
        },
        printCostFormula: { kind: 'flat', fixedCostDecimal: '400' },
      },
      { format: 'paperback', businessModel: 'net_profit_split' },
    );
    const splitRes = evaluateV2Waterfall(
      {
        listPriceMinor: 2000,
        publishingCurrency: 'USD',
        calculationCurrency: 'USD',
        format: 'paperback',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
      },
      splitPack,
    );
    expect(splitRes.netPublisherProceeds.amountMinor).toBe(480);

    // 2. aggregator_pass_through: $4.99 * 0.60 = 299.4 -> 299 (zero double-counting)
    const aggPack = makePack(
      {
        royaltyFormula: {
          kind: 'aggregator_pass_through',
          feeBasis: 'of_retail_list',
          authorShareRateDecimal: '0.60',
        },
      },
      { businessModel: 'aggregator_pass_through' },
    );
    const aggRes = evaluateV2Waterfall(
      {
        listPriceMinor: 499,
        publishingCurrency: 'USD',
        calculationCurrency: 'USD',
        format: 'ebook',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
      },
      aggPack,
    );
    expect(aggRes.netPublisherProceeds.amountMinor).toBe(299);

    // 3. pool_consumption_share: 1000 KENP * 0.45 cents = 450 cents, explicitly estimated
    const poolPack = makePack(
      {
        royaltyFormula: {
          kind: 'pool_consumption_share',
          estimatedRatePerUnitDecimal: '0.45',
          unitLabel: 'kenp_page',
          calculationBasis: 'per_consumption_unit',
        },
      },
      { businessModel: 'pool_consumption' },
    );
    const poolRes = evaluateV2Waterfall(
      {
        listPriceMinor: 0,
        publishingCurrency: 'USD',
        calculationCurrency: 'USD',
        format: 'ebook',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
        consumptionUnits: '1000',
      },
      poolPack,
    );
    expect(poolRes.netPublisherProceeds.amountMinor).toBe(450);
    expect(poolRes.valueKind).toBe('estimated');
    expect(poolRes.provenance).toBe('estimate');

    // 4. library_lending (CPC): $10.00 / 10 * 0.50 = $0.50
    const libPack = makePack(
      {
        royaltyFormula: {
          kind: 'library_lending',
          model: 'cpc',
          rateDecimal: '0.50',
          cpcDivisor: 10,
          calculationBasis: 'of_retail_list',
        },
      },
      { businessModel: 'library_lending' },
    );
    const libRes = evaluateV2Waterfall(
      {
        listPriceMinor: 1000,
        publishingCurrency: 'USD',
        calculationCurrency: 'USD',
        format: 'ebook',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
      },
      libPack,
    );
    expect(libRes.netPublisherProceeds.amountMinor).toBe(50);
  });

  it('handles 0-, 2-, and 3-decimal currencies, explicit FX snapshots, and fails closed on missing FX', () => {
    const usdPack = makePack({
      royaltyFormula: {
        kind: 'direct_retail_rate',
        rateDecimal: '0.70',
        calculationBasis: 'of_tax_excluded_list',
        deliveryDeductionFactorDecimal: '0',
      },
    });

    // Missing FX snapshot fails closed
    expect(() =>
      evaluateV2Waterfall(
        {
          listPriceMinor: 1000,
          publishingCurrency: 'USD',
          calculationCurrency: 'JPY',
          format: 'ebook',
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
        },
        usdPack,
      ),
    ).toThrow(CalcCurrencyMismatchError);

    // USD -> JPY (2-decimal to 0-decimal)
    const jpyFx: FxRateSnapshot = {
      baseCurrency: 'USD',
      quoteCurrency: 'JPY',
      rateDecimal: '150.00',
      source: 'test_fx',
      provenance: 'official_fact',
      retrievedAt: '2026-06-01',
      effectiveFrom: '2026-06-01',
      effectiveTo: null,
    };
    const jpyRes = evaluateV2Waterfall(
      {
        listPriceMinor: 1000, // $10.00 -> $7.00 net -> 1050 JPY
        publishingCurrency: 'USD',
        calculationCurrency: 'JPY',
        format: 'ebook',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
        fxSnapshot: jpyFx,
      },
      usdPack,
    );
    expect(jpyRes.netPublisherProceeds.currency).toBe('JPY');
    expect(jpyRes.netPublisherProceeds.amountMinor).toBe(1050);
    expect(jpyRes.fxConversion?.fromMinorUnitExponent).toBe(2);
    expect(jpyRes.fxConversion?.toMinorUnitExponent).toBe(0);

    // USD -> BHD (2-decimal to 3-decimal): $10.00 -> $7.00 * 0.376 = 2.632 BHD = 2632 fils
    const bhdFx: FxRateSnapshot = {
      ...jpyFx,
      quoteCurrency: 'BHD',
      rateDecimal: '0.376',
    };
    const bhdRes = evaluateV2Waterfall(
      {
        listPriceMinor: 1000,
        publishingCurrency: 'USD',
        calculationCurrency: 'BHD',
        format: 'ebook',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
        fxSnapshot: bhdFx,
      },
      usdPack,
    );
    expect(bhdRes.netPublisherProceeds.currency).toBe('BHD');
    expect(bhdRes.netPublisherProceeds.amountMinor).toBe(2632);
    expect(bhdRes.fxConversion?.toMinorUnitExponent).toBe(3);
  });

  it('enforces contractual precedence (Amendment > Agreement > RulePack) and rejects conflicts & user overrides', () => {
    const pack = makePack({
      royaltyFormula: {
        kind: 'direct_retail_rate',
        rateDecimal: '0.70',
        calculationBasis: 'of_tax_excluded_list',
        deliveryDeductionFactorDecimal: '0',
      },
    });
    const userId = parseUserId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    const agreementId = parseAgreementId('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    const agreement: ContractualAgreement = {
      id: agreementId,
      userId,
      platformId: pack.platformId,
      agreementKey: 'AGR-001',
      agreementVersion: 1,
      supersedesAgreementId: null,
      verificationStatus: 'verified',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      coverageScope: { platformId: pack.platformId },
      terms: { royaltyRateDecimal: '0.75' },
      contentHash: 'sha256:' + 'b'.repeat(64),
      sourceRef: 'contract-pdf',
    };
    const amendment: ContractualAmendment = {
      id: parseAmendmentId('cccccccc-cccc-4ccc-8ccc-cccccccccccc'),
      userId,
      agreementId,
      platformId: pack.platformId,
      amendmentKey: 'AMD-001',
      amendmentVersion: 1,
      supersedesAmendmentId: null,
      verificationStatus: 'verified',
      effectiveFrom: '2026-05-01',
      effectiveTo: null,
      coverageScope: { platformId: pack.platformId, format: 'ebook' },
      terms: { royaltyRateDecimal: '0.80' },
      contentHash: 'sha256:' + 'c'.repeat(64),
      executedEvidenceRef: 'amendment-pdf',
    };

    const res = evaluateV2Waterfall(
      {
        listPriceMinor: 1000,
        publishingCurrency: 'USD',
        calculationCurrency: 'USD',
        format: 'ebook',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
        agreements: [agreement],
        amendments: [amendment],
      },
      pack,
    );
    expect(res.netPublisherProceeds.amountMinor).toBe(800);
    expect(res.manifest.contractualAgreementSnapshot?.id).toBe(agreementId);
    expect(res.manifest.contractualAmendmentSnapshot?.id).toBe(amendment.id);

    // Overlapping agreements fail closed
    expect(() =>
      evaluateV2Waterfall(
        {
          listPriceMinor: 1000,
          publishingCurrency: 'USD',
          calculationCurrency: 'USD',
          format: 'ebook',
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
          agreements: [
            agreement,
            { ...agreement, id: parseAgreementId('dddddddd-dddd-4ddd-8ddd-dddddddddddd') },
          ],
        },
        pack,
      ),
    ).toThrow(CalcContractConflictError);

    // User override fails closed
    expect(() =>
      evaluateV2Waterfall(
        {
          listPriceMinor: 1000,
          publishingCurrency: 'USD',
          calculationCurrency: 'USD',
          format: 'ebook',
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
          agreements: [agreement],
          userScenarioOverrides: { royaltyRateDecimal: '0.90' },
        },
        pack,
      ),
    ).toThrow(CalcContractConflictError);
  });

  it('enforces resource budgets, BigInt bit-length limits, and non-production coverage fail-closed', () => {
    const unsupportedPack = makePack({}, { coverageStatus: 'pending_verification' });
    expect(() =>
      evaluateV2Waterfall(
        {
          listPriceMinor: 1000,
          publishingCurrency: 'USD',
          calculationCurrency: 'USD',
          format: 'ebook',
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
        },
        unsupportedPack,
      ),
    ).toThrow(CalcUnsupportedCoverageError);

    // BigInt > 256-bit reduced overflow: coprime 45-decimal factors -> 10^90 denominator (~299 bits > 256 bits)
    const hugeDecimalPack = makePack({
      royaltyFormula: {
        kind: 'direct_retail_rate',
        rateDecimal: `0.${'7'.repeat(45)}`,
        calculationBasis: 'of_tax_excluded_list',
        deliveryDeductionFactorDecimal: '0',
      },
    });
    expect(() =>
      evaluateV2Waterfall(
        {
          listPriceMinor: 1001,
          publishingCurrency: 'USD',
          calculationCurrency: 'INR',
          format: 'ebook',
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
          fxSnapshot: {
            baseCurrency: 'USD',
            quoteCurrency: 'INR',
            rateDecimal: `1.${'3'.repeat(45)}`,
            source: 'test',
            provenance: 'official_fact',
            retrievedAt: '2026-06-01',
            effectiveFrom: '2026-06-01',
            effectiveTo: null,
          },
        },
        hugeDecimalPack,
      ),
    ).toThrow(CalcOverflowError);

    // Scenario count > 32 fails closed
    const validPack = makePack({});
    const tooManyScenarios = Array.from(
      { length: EVALUATOR_BUDGET_LIMITS.MAX_SCENARIOS + 1 },
      (_, i) => ({
        scenarioId: `s-${i}`,
        input: {
          listPriceMinor: 499,
          publishingCurrency: 'USD' as const,
          calculationCurrency: 'USD' as const,
          format: 'ebook' as const,
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
        },
        rulePack: validPack,
      }),
    );
    expect(() => evaluateV2Batch(tooManyScenarios)).toThrow(CalcBudgetExceededError);
  });

  it('benchmarks representative 32-scenario multi-platform workload within budget headroom', () => {
    const pack = makePack(
      {
        royaltyFormula: {
          kind: 'wholesale_publisher_compensation',
          wholesaleDiscountRateDecimal: '0.55',
          marketAccessFeeRateDecimal: '0.01875',
          calculationBasis: 'of_tax_excluded_list',
        },
        printCostFormula: {
          kind: 'piecewise_brackets',
          brackets: [
            { minPages: 24, maxPages: 110, formula: { kind: 'flat', fixedCostDecimal: '230' } },
            {
              minPages: 111,
              maxPages: 828,
              formula: { kind: 'linear', fixedCostDecimal: '100', perPageCostDecimal: '1.2' },
            },
          ],
        },
      },
      { format: 'paperback', businessModel: 'wholesale_discount' },
    );

    const fx: FxRateSnapshot = {
      baseCurrency: 'USD',
      quoteCurrency: 'INR',
      rateDecimal: '84.50',
      source: 'bench',
      provenance: 'official_fact',
      retrievedAt: '2026-06-01',
      effectiveFrom: '2026-06-01',
      effectiveTo: null,
    };

    const requests = Array.from({ length: 32 }, (_, i) => ({
      scenarioId: `bench-${i}`,
      input: {
        listPriceMinor: 1499 + i * 100,
        publishingCurrency: 'USD' as const,
        calculationCurrency: 'INR' as const,
        format: 'paperback' as const,
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
        pages: 150 + i * 5,
        fxSnapshot: fx,
      },
      rulePack: pack,
    }));

    const start = performance.now();
    const batch = evaluateV2Batch(requests);
    const elapsedMs = performance.now() - start;

    expect(batch.results).toHaveLength(32);
    expect(batch.totalOpsUsed).toBeLessThanOrEqual(EVALUATOR_BUDGET_LIMITS.MAX_REQUEST_OPS);
    expect(batch.results[0]!.result.opsUsed).toBeLessThanOrEqual(
      EVALUATOR_BUDGET_LIMITS.MAX_UNIT_OPS,
    );
    expect(elapsedMs).toBeLessThan(1000);
  });

  it('rejects invalid inputs, format/currency mismatches, pre-evaluation bounds, and missing tiers/pages/quotes', () => {
    const validPack = makePack({});
    const baseInput = {
      listPriceMinor: 499,
      publishingCurrency: 'USD' as const,
      calculationCurrency: 'USD' as const,
      format: 'ebook' as const,
      territory: parseTerritoryCode('US'),
      asOfDate: '2026-06-01',
    };

    expect(() => evaluateV2Waterfall(null as unknown as typeof baseInput, validPack)).toThrow(
      CalcInputValidationError,
    );
    expect(() => evaluateV2Waterfall({ ...baseInput, listPriceMinor: -1 }, validPack)).toThrow(
      CalcInputValidationError,
    );
    expect(() => evaluateV2Waterfall({ ...baseInput, format: 'paperback' }, validPack)).toThrow(
      CalcFormatMismatchError,
    );
    expect(() =>
      evaluateV2Waterfall({ ...baseInput, publishingCurrency: 'EUR' }, validPack),
    ).toThrow(CalcInputValidationError);

    // Pre-evaluation pack bounds
    expect(() =>
      evaluateV2Waterfall(baseInput, {
        ...validPack,
        content: { ...validPack.content, schemaVersion: 1 as unknown as 2 },
      }),
    ).toThrow(RulePackIncompatibleError);

    expect(() =>
      evaluateV2Waterfall(
        baseInput,
        makePack({
          route: {
            routeId: validPack.routeId,
            hopChain: ['a', 'b', 'c', 'd', 'e'].map((x) => parsePlatformId(x)),
            feeBasis: 'of_retail_list',
          },
        }),
      ),
    ).toThrow(CalcBudgetExceededError);

    expect(() =>
      evaluateV2Waterfall(
        baseInput,
        makePack({
          route: {
            routeId: validPack.routeId,
            hopChain: [parsePlatformId('a'), parsePlatformId('b'), parsePlatformId('a')],
            feeBasis: 'of_retail_list',
          },
        }),
      ),
    ).toThrow(RulePackIncompatibleError);

    expect(() =>
      evaluateV2Waterfall(
        baseInput,
        makePack({
          royaltyTiers: Array.from(
            { length: EVALUATOR_BUDGET_LIMITS.MAX_BRACKETS_OR_TIERS + 1 },
            (_, idx) => ({
              tierId: `t-${idx}`,
              name: `Tier ${idx}`,
              minPriceMinor: 0,
              maxPriceMinor: 1000,
              formula: validPack.content.royaltyFormula,
            }),
          ),
        }),
      ),
    ).toThrow(CalcBudgetExceededError);

    expect(() =>
      evaluateV2Waterfall(
        baseInput,
        makePack({
          printCostFormula: {
            kind: 'piecewise_brackets',
            brackets: Array.from(
              { length: EVALUATOR_BUDGET_LIMITS.MAX_BRACKETS_OR_TIERS + 1 },
              (_, idx) => ({
                minPages: idx * 10,
                maxPages: idx * 10 + 9,
                formula: { kind: 'flat' as const, fixedCostDecimal: '100' },
              }),
            ),
          },
        }),
      ),
    ).toThrow(CalcBudgetExceededError);

    // Royalty tiers selection & mismatch
    const tieredPack = makePack({
      royaltyTiers: [
        {
          tierId: 'low',
          name: 'Low Tier',
          minPriceMinor: 299,
          maxPriceMinor: 999,
          formula: validPack.content.royaltyFormula,
        },
      ],
    });
    expect(() => evaluateV2Waterfall({ ...baseInput, listPriceMinor: 100 }, tieredPack)).toThrow(
      NoMatchingRoyaltyTierError,
    );
    expect(() =>
      evaluateV2Waterfall({ ...baseInput, selectedTierId: 'missing' }, tieredPack),
    ).toThrow(NoMatchingRoyaltyTierError);
    expect(
      evaluateV2Waterfall({ ...baseInput, selectedTierId: 'low' }, tieredPack).netPublisherProceeds
        .amountMinor,
    ).toBe(349);

    // Print cost validation: linear missing pages, piecewise missing/out-of-range, quote_required missing/invalid
    const linearPack = makePack(
      { printCostFormula: { kind: 'linear', fixedCostDecimal: '100', perPageCostDecimal: '1' } },
      { format: 'paperback' },
    );
    expect(() => evaluateV2Waterfall({ ...baseInput, format: 'paperback' }, linearPack)).toThrow(
      CalcInputValidationError,
    );

    const bracketPack = makePack(
      {
        printCostFormula: {
          kind: 'piecewise_brackets',
          brackets: [
            { minPages: 24, maxPages: 100, formula: { kind: 'flat', fixedCostDecimal: '200' } },
          ],
        },
      },
      { format: 'paperback' },
    );
    expect(() => evaluateV2Waterfall({ ...baseInput, format: 'paperback' }, bracketPack)).toThrow(
      CalcInputValidationError,
    );
    expect(() =>
      evaluateV2Waterfall({ ...baseInput, format: 'paperback', pages: 500 }, bracketPack),
    ).toThrow(CalcInputValidationError);

    const quotePack = makePack(
      { printCostFormula: { kind: 'quote_required', reason: 'Custom quote' } },
      { format: 'paperback' },
    );
    expect(() => evaluateV2Waterfall({ ...baseInput, format: 'paperback' }, quotePack)).toThrow(
      CalcUnsupportedCoverageError,
    );
    expect(() =>
      evaluateV2Waterfall(
        { ...baseInput, format: 'paperback', userPrintQuoteMinor: -10 },
        quotePack,
      ),
    ).toThrow(CalcInputValidationError);

    // Pool consumption missing units
    const poolPack = makePack({
      royaltyFormula: {
        kind: 'pool_consumption_share',
        estimatedRatePerUnitDecimal: '0.004',
        unitLabel: 'kenp_page',
        calculationBasis: 'per_consumption_unit',
      },
    });
    expect(() => evaluateV2Waterfall(baseInput, poolPack)).toThrow(CalcInputValidationError);

    // Library lending ocou
    const ocouPack = makePack({
      royaltyFormula: {
        kind: 'library_lending',
        model: 'ocou',
        rateDecimal: '0.50',
        calculationBasis: 'of_retail_list',
      },
    });
    expect(evaluateV2Waterfall(baseInput, ocouPack).netPublisherProceeds.amountMinor).toBe(250);
  });

  it('enforces FX snapshot currency match, positive rate, minor-unit scaling, contract mismatches, and budget/route limits', () => {
    const usdPack = makePack({});
    const jpyPack = makePack({}, { currency: 'JPY' });

    // FX snapshot currency mismatch & invalid rate
    expect(() =>
      evaluateV2Waterfall(
        {
          listPriceMinor: 499,
          publishingCurrency: 'USD',
          calculationCurrency: 'INR',
          format: 'ebook',
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
          fxSnapshot: {
            baseCurrency: 'EUR',
            quoteCurrency: 'INR',
            rateDecimal: '90',
            source: 'test',
            provenance: 'official_fact',
            retrievedAt: '2026-06-01',
            effectiveFrom: '2026-06-01',
            effectiveTo: null,
          },
        },
        usdPack,
      ),
    ).toThrow(CalcInputValidationError);

    expect(() =>
      evaluateV2Waterfall(
        {
          listPriceMinor: 499,
          publishingCurrency: 'USD',
          calculationCurrency: 'INR',
          format: 'ebook',
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
          fxSnapshot: {
            baseCurrency: 'USD',
            quoteCurrency: 'INR',
            rateDecimal: '0',
            source: 'test',
            provenance: 'official_fact',
            retrievedAt: '2026-06-01',
            effectiveFrom: '2026-06-01',
            effectiveTo: null,
          },
        },
        usdPack,
      ),
    ).toThrow(CalcInputValidationError);

    // expDiff < 0 (USD exp=2 -> JPY exp=0) and expDiff > 0 (JPY exp=0 -> USD exp=2)
    const usdToJpy = evaluateV2Waterfall(
      {
        listPriceMinor: 1000,
        publishingCurrency: 'USD',
        calculationCurrency: 'JPY',
        format: 'ebook',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
        fxSnapshot: {
          baseCurrency: 'USD',
          quoteCurrency: 'JPY',
          rateDecimal: '150',
          source: 'test',
          provenance: 'official_fact',
          retrievedAt: '2026-06-01',
          effectiveFrom: '2026-06-01',
          effectiveTo: null,
        },
      },
      usdPack,
    );
    expect(usdToJpy.netPublisherProceeds.amountMinor).toBe(1050);

    const jpyToUsd = evaluateV2Waterfall(
      {
        listPriceMinor: 1000,
        publishingCurrency: 'JPY',
        calculationCurrency: 'USD',
        format: 'ebook',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
        fxSnapshot: {
          baseCurrency: 'JPY',
          quoteCurrency: 'USD',
          rateDecimal: '0.01',
          source: 'test',
          provenance: 'official_fact',
          retrievedAt: '2026-06-01',
          effectiveFrom: '2026-06-01',
          effectiveTo: null,
        },
      },
      jpyPack,
    );
    expect(jpyToUsd.netPublisherProceeds.amountMinor).toBe(700);

    // Contract resolver: AMENDMENT_AGREEMENT_MISMATCH, OVERLAPPING_AMENDMENTS, USER_OVERRIDE_FORBIDDEN
    const agreementA: ContractualAgreement = {
      id: parseAgreementId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
      userId: parseUserId('99999999-9999-4999-8999-999999999999'),
      platformId: usdPack.platformId,
      agreementKey: 'AGR-1',
      agreementVersion: 1,
      supersedesAgreementId: null,
      verificationStatus: 'verified',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      coverageScope: { platformId: usdPack.platformId },
      terms: { royaltyRateDecimal: '0.75' },
      contentHash: 'sha256:' + '1'.repeat(64),
      sourceRef: 'agr.pdf',
    };
    const mismatchAmendment: ContractualAmendment = {
      id: parseAmendmentId('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
      userId: agreementA.userId,
      agreementId: parseAgreementId('cccccccc-cccc-4ccc-8ccc-cccccccccccc'),
      platformId: usdPack.platformId,
      amendmentKey: 'AMD-1',
      amendmentVersion: 1,
      supersedesAmendmentId: null,
      verificationStatus: 'verified',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      coverageScope: { platformId: usdPack.platformId },
      terms: { royaltyRateDecimal: '0.80' },
      contentHash: 'sha256:' + '2'.repeat(64),
      executedEvidenceRef: 'amd.pdf',
    };

    expect(() =>
      evaluateV2Waterfall(
        {
          listPriceMinor: 499,
          publishingCurrency: 'USD',
          calculationCurrency: 'USD',
          format: 'ebook',
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
          agreements: [agreementA],
          amendments: [mismatchAmendment],
        },
        usdPack,
      ),
    ).toThrow(CalcContractConflictError);

    const amd1: ContractualAmendment = { ...mismatchAmendment, agreementId: agreementA.id };
    const amd2: ContractualAmendment = {
      ...amd1,
      id: parseAmendmentId('dddddddd-dddd-4ddd-8ddd-dddddddddddd'),
      amendmentKey: 'AMD-2',
    };
    expect(() =>
      evaluateV2Waterfall(
        {
          listPriceMinor: 499,
          publishingCurrency: 'USD',
          calculationCurrency: 'USD',
          format: 'ebook',
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
          agreements: [agreementA],
          amendments: [amd1, amd2],
        },
        usdPack,
      ),
    ).toThrow(CalcContractConflictError);

    expect(() =>
      evaluateV2Waterfall(
        {
          listPriceMinor: 499,
          publishingCurrency: 'USD',
          calculationCurrency: 'USD',
          format: 'ebook',
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
          userScenarioOverrides: { royaltyRateDecimal: '0.99' },
        },
        usdPack,
      ),
    ).toThrow(CalcContractConflictError);

    // Distinct route limit (> 16) in evaluateV2Batch
    const tooManyRoutes = Array.from(
      { length: EVALUATOR_BUDGET_LIMITS.MAX_ROUTES + 1 },
      (_, i) => ({
        scenarioId: `route-${i}`,
        input: {
          listPriceMinor: 499,
          publishingCurrency: 'USD' as const,
          calculationCurrency: 'USD' as const,
          format: 'ebook' as const,
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
        },
        rulePack: makePack({}, { routeId: parseRouteId(`route_${i}`) }),
      }),
    );
    expect(() => evaluateV2Batch(tooManyRoutes)).toThrow(CalcBudgetExceededError);

    // Rational budget: DECIMAL_LENGTH_EXCEEDED, round overflow, unit/request op budgets, and unreduced bit overflow
    const budget = new BudgetedRationalContext();
    expect(() => budget.fromDecimal(`0.${'1'.repeat(55)}`)).toThrow(CalcBudgetExceededError);
    expect(() =>
      budget.round(Rational.from(BigInt(Number.MAX_SAFE_INTEGER) + 100n, 1n), 'round_half_up'),
    ).toThrow(CalcOverflowError);

    const tightUnitBudget = new BudgetedRationalContext(0, 1, 10);
    tightUnitBudget.recordOp('op1');
    expect(() => tightUnitBudget.recordOp('op2')).toThrow(CalcBudgetExceededError);

    const tightReqBudget = new BudgetedRationalContext(9, 10, 10);
    tightReqBudget.recordOp('op1');
    expect(() => tightReqBudget.recordOp('op2')).toThrow(CalcBudgetExceededError);

    // Unreduced bit-length overflow (> 512 bits) before reduction
    const bigA = Rational.from(1n << 255n, (1n << 255n) - 1n);
    const bigB = Rational.from((1n << 255n) - 2n, (1n << 255n) - 3n);
    expect(() => budget.add(bigA, bigB)).toThrow(CalcOverflowError);

    // ORPHANED_AMENDMENT (amendment without matching verified agreement)
    expect(() =>
      evaluateV2Waterfall(
        {
          listPriceMinor: 499,
          publishingCurrency: 'USD',
          calculationCurrency: 'USD',
          format: 'ebook',
          territory: parseTerritoryCode('US'),
          asOfDate: '2026-06-01',
          agreements: [],
          amendments: [amd1],
        },
        usdPack,
      ),
    ).toThrow(CalcContractConflictError);

    // VAT inclusive_deducted_before_royalty & net_profit_split with negative grossProfit
    const vatAndLossPack = makePack(
      {
        royaltyFormula: {
          kind: 'net_profit_split',
          channelFeeRateDecimal: '0.50',
          creatorShareRateDecimal: '0.80',
          calculationBasis: 'of_gross_profit',
        },
        printCostFormula: { kind: 'flat', fixedCostDecimal: '1000' },
        taxAndDeductionPolicy: {
          vatHandling: 'inclusive_deducted_before_royalty',
          defaultVatRateDecimal: '0.20',
        },
      },
      { format: 'paperback', businessModel: 'net_profit_split' },
    );
    const vatLossRes = evaluateV2Waterfall(
      {
        listPriceMinor: 1200,
        publishingCurrency: 'USD',
        calculationCurrency: 'USD',
        format: 'paperback',
        territory: parseTerritoryCode('US'),
        asOfDate: '2026-06-01',
      },
      vatAndLossPack,
    );
    expect(vatLossRes.netPublisherProceeds.amountMinor).toBe(-500);
  });
});
