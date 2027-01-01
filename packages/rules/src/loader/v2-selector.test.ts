import {
  parsePlatformId,
  parseRouteId,
  parseRulePackId,
  parseSourceId,
  parseTerritoryCode,
} from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import { RulePackInvalidError, RulePackNotFoundError } from '../errors/rule-pack-error';
import { computeRulePackContentHash } from '../hashing/content-hash';
import type { RulePackContentV2, RulePackV2 } from '../schema/v2-types';
import { findRulePacksV2, selectRulePackV2 } from './v2-selector';

function buildPack(overrides: Partial<RulePackV2> = {}): RulePackV2 {
  const platformId = overrides.platformId ?? parsePlatformId('kdp_test');
  const routeId = overrides.routeId ?? parseRouteId('kdp_direct_us');
  const territory = overrides.territory ?? parseTerritoryCode('US');
  const format = overrides.format ?? 'ebook';
  const currency = overrides.currency ?? 'USD';
  const variantKey = overrides.variantKey ?? 'default';
  const businessModel = overrides.businessModel ?? 'retail_sale';

  const content: RulePackContentV2 = {
    schemaVersion: 2,
    coverage: {
      platformId,
      routeId,
      territory,
      format,
      currency,
      variantKey,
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
      minListPriceMinor: 299,
      maxListPriceMinor: 999,
      minPages: null,
      maxPages: null,
    },
  };

  return {
    id: parseRulePackId('11111111-1111-4111-8111-111111111111'),
    schemaVersion: 2,
    packKey: 'TEST_V2_SELECTOR',
    version: '1.0.0',
    platformId,
    routeId,
    territory,
    format,
    currency,
    variantKey,
    businessModel,
    coverageStatus: 'production_supported',
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    status: 'published',
    sourceId: parseSourceId('22222222-2222-4222-8222-222222222222'),
    sourceRef: 'https://example.com/test',
    sourceRetrievedAt: '2026-12-31',
    supersedesPackId: null,
    contentHash: computeRulePackContentHash(content),
    content,
    ...overrides,
  };
}

describe('RulePackV2 Selector (findRulePacksV2 & selectRulePackV2)', () => {
  it('filters across all configuration dimensions and selects highest SemVer', () => {
    const base = buildPack({
      version: '1.0.0',
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-12-31',
    });
    const newer = buildPack({
      id: parseRulePackId('11111111-1111-4111-8111-111111111112'),
      version: '1.2.0',
      effectiveFrom: '2026-03-01',
      effectiveTo: '2026-09-30',
    });
    const wrongPlatform = buildPack({ platformId: parsePlatformId('other_plat') });
    const wrongRoute = buildPack({ routeId: parseRouteId('other_route') });
    const wrongTerritory = buildPack({ territory: parseTerritoryCode('GB') });
    const wrongFormat = buildPack({ format: 'paperback' });
    const wrongCurrency = buildPack({ currency: 'EUR' });
    const wrongVariant = buildPack({ variantKey: 'large_print' });
    const wrongModel = buildPack({ businessModel: 'wholesale_discount' });
    const retired = buildPack({ status: 'retired' });
    const pending = buildPack({ coverageStatus: 'pending_verification' });
    const future = buildPack({ effectiveFrom: '2027-01-01' });
    const expired = buildPack({ effectiveFrom: '2025-01-01', effectiveTo: '2025-12-31' });

    const all = [
      base,
      newer,
      wrongPlatform,
      wrongRoute,
      wrongTerritory,
      wrongFormat,
      wrongCurrency,
      wrongVariant,
      wrongModel,
      retired,
      pending,
      future,
      expired,
    ];

    const matches = findRulePacksV2(all, {
      platformId: base.platformId,
      routeId: base.routeId,
      territory: base.territory,
      format: base.format,
      currency: base.currency,
      variantKey: 'default',
      businessModel: 'retail_sale',
      asOf: new Date('2026-06-15T12:00:00Z'),
    });

    expect(matches.map((m) => m.version)).toEqual(['1.2.0', '1.0.0']);
    const selected = selectRulePackV2(all, {
      platformId: base.platformId,
      territory: base.territory,
      format: base.format,
      currency: base.currency,
      asOf: '2026-06-15',
    });
    expect(selected.version).toBe('1.2.0');
  });

  it('supports explicit status and allowedCoverageStatuses overrides for staging/verification', () => {
    const pendingRetired = buildPack({
      status: 'retired',
      coverageStatus: 'pending_verification',
    });

    expect(() =>
      selectRulePackV2([pendingRetired], {
        platformId: pendingRetired.platformId,
        territory: pendingRetired.territory,
        format: pendingRetired.format,
        currency: pendingRetired.currency,
        asOf: '2026-06-01',
      }),
    ).toThrow(RulePackNotFoundError);

    const found = selectRulePackV2([pendingRetired], {
      platformId: pendingRetired.platformId,
      territory: pendingRetired.territory,
      format: pendingRetired.format,
      currency: pendingRetired.currency,
      asOf: '2026-06-01',
      status: 'retired',
      allowedCoverageStatuses: ['pending_verification'],
    });
    expect(found.id).toBe(pendingRetired.id);
  });

  it('respects inclusive effectiveFrom/effectiveTo boundaries and rejects invalid asOf', () => {
    const bounded = buildPack({ effectiveFrom: '2026-05-01', effectiveTo: '2026-05-31' });

    expect(
      selectRulePackV2([bounded], {
        platformId: bounded.platformId,
        territory: bounded.territory,
        format: bounded.format,
        currency: bounded.currency,
        asOf: '2026-05-01',
      }).id,
    ).toBe(bounded.id);

    expect(
      selectRulePackV2([bounded], {
        platformId: bounded.platformId,
        territory: bounded.territory,
        format: bounded.format,
        currency: bounded.currency,
        asOf: '2026-05-31',
      }).id,
    ).toBe(bounded.id);

    expect(() =>
      selectRulePackV2([bounded], {
        platformId: bounded.platformId,
        territory: bounded.territory,
        format: bounded.format,
        currency: bounded.currency,
        asOf: '2026-06-01',
      }),
    ).toThrow(RulePackNotFoundError);

    expect(() =>
      selectRulePackV2([bounded], {
        platformId: bounded.platformId,
        territory: bounded.territory,
        format: bounded.format,
        currency: bounded.currency,
        asOf: 'not-a-date',
      }),
    ).toThrow(RulePackInvalidError);
  });
});
