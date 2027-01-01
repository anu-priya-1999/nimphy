import { describe, expect, it } from 'vitest';
import {
  BOOK_FORMATS_V2,
  CurrencyMismatchError,
  InvalidIdentifierError,
  InvalidMoneyError,
  Money,
  PUBLISHING_CURRENCIES,
  coverageScopesOverlap,
  effectivePeriodsOverlap,
  getPublishingMinorUnitExponent,
  isBookFormatV2,
  isBusinessModel,
  isContractualEligibility,
  isCoverageStatus,
  isFeeBasis,
  isPlatformRegistryStatus,
  isProviderRole,
  isPublishingCurrency,
  isSourceAuthoritativeForProduction,
  isSourceAuthorityType,
  isSourceLicensingStatus,
  isSourceType,
  isValueKind,
  parseAgreementId,
  parseAmendmentId,
  parsePlatformId,
  parsePublishingCurrencyCode,
  parseRouteId,
  parseSourceId,
  parseTerritoryCode,
  parseUserId,
  validateAmendmentScopeInheritance,
  validateDistributionRoute,
} from '../index';

describe('Domain v2 Publishing & Multi-Currency Primitives', () => {
  it('supports 0-, 2-, and 3-decimal ISO 4217 publishing currencies', () => {
    expect(isPublishingCurrency('JPY')).toBe(true);
    expect(isPublishingCurrency('USD')).toBe(true);
    expect(isPublishingCurrency('INR')).toBe(true);
    expect(isPublishingCurrency('BHD')).toBe(true);
    expect(PUBLISHING_CURRENCIES.includes('KWD')).toBe(true);

    expect(getPublishingMinorUnitExponent('JPY')).toBe(0);
    expect(getPublishingMinorUnitExponent('KRW')).toBe(0);
    expect(getPublishingMinorUnitExponent('USD')).toBe(2);
    expect(getPublishingMinorUnitExponent('INR')).toBe(2);
    expect(getPublishingMinorUnitExponent('BHD')).toBe(3);
    expect(getPublishingMinorUnitExponent('KWD')).toBe(3);

    expect(parsePublishingCurrencyCode(' bhd ')).toBe('BHD');
  });

  it('constructs and formats 0-, 2-, and 3-decimal Money via ofPublishing and fromDecimalPublishing', () => {
    const jpy = Money.fromDecimalPublishing('1500', 'JPY');
    expect(jpy.amountMinor).toBe(1500);
    expect(jpy.toDecimalString()).toBe('1500');

    const inr = Money.fromDecimalPublishing('499.50', 'INR');
    expect(inr.amountMinor).toBe(49950);
    expect(inr.toDecimalString()).toBe('499.50');

    const bhd = Money.fromDecimalPublishing('3.765', 'BHD');
    expect(bhd.amountMinor).toBe(3765);
    expect(bhd.toDecimalString()).toBe('3.765');

    expect(() => Money.fromDecimalPublishing('3.7654', 'BHD')).toThrow(InvalidMoneyError);
    expect(() => Money.assertSameCurrency(jpy, bhd, 'test')).toThrow(CurrencyMismatchError);
  });

  it('supports audiobook in BOOK_FORMATS_V2 while preserving v1 BOOK_FORMATS', () => {
    expect(isBookFormatV2('audiobook')).toBe(true);
    expect(BOOK_FORMATS_V2).toEqual(['ebook', 'paperback', 'hardcover', 'audiobook']);
  });

  it('validates v2 branded identifiers', () => {
    const uuid = '11111111-1111-4111-8111-111111111111';
    expect(parseSourceId(uuid)).toBe(uuid);
    expect(parseAgreementId(uuid)).toBe(uuid);
    expect(parseAmendmentId(uuid)).toBe(uuid);
    expect(parsePlatformId('amazon_kdp')).toBe('amazon_kdp');
    expect(parseRouteId('kdp_direct_us')).toBe('kdp_direct_us');
    expect(parseTerritoryCode('us')).toBe('US');
    expect(parseTerritoryCode('GLOBAL')).toBe('GLOBAL');

    expect(() => parsePlatformId('INVALID PLATFORM!')).toThrow(InvalidIdentifierError);
    expect(() => parseTerritoryCode('123')).toThrow(InvalidIdentifierError);
  });

  it('validates source authority, distribution route DAGs, and contractual scope inheritance', () => {
    expect(
      isSourceAuthoritativeForProduction('official_first_party_doc', 'verified_official'),
    ).toBe(true);
    expect(isSourceAuthoritativeForProduction('third_party_reference_only', 'reference_only')).toBe(
      false,
    );
    expect(isSourceAuthoritativeForProduction('official_first_party_doc', 'unverified')).toBe(
      false,
    );

    const kdp = parsePlatformId('kdp');
    const d2d = parsePlatformId('d2d');
    const kobo = parsePlatformId('kobo');

    expect(
      validateDistributionRoute({
        routeId: parseRouteId('d2d_kobo'),
        originPlatformId: d2d,
        downstreamPlatformId: kobo,
        hopChain: [d2d, kobo],
        hopCount: 2,
        businessModel: 'aggregator_pass_through',
        feeBasis: 'of_retail_list',
        coverageStatus: 'discovered',
      }),
    ).toEqual([]);

    expect(
      validateDistributionRoute({
        routeId: parseRouteId('cyclic'),
        originPlatformId: d2d,
        downstreamPlatformId: kobo,
        hopChain: [d2d, kobo, d2d],
        hopCount: 3,
        businessModel: 'aggregator_pass_through',
        feeBasis: 'of_retail_list',
        coverageStatus: 'discovered',
      }).length,
    ).toBeGreaterThan(0);

    expect(effectivePeriodsOverlap('2026-01-01', '2026-06-30', '2026-06-30', null)).toBe(true);
    expect(effectivePeriodsOverlap('2026-01-01', '2026-06-30', '2026-07-01', null)).toBe(false);

    expect(
      coverageScopesOverlap(
        { platformId: kdp, territory: parseTerritoryCode('US') },
        { platformId: kdp, format: 'ebook' },
      ),
    ).toBe(true);
    expect(
      coverageScopesOverlap(
        { platformId: kdp, territory: parseTerritoryCode('US') },
        { platformId: kdp, territory: parseTerritoryCode('GB') },
      ),
    ).toBe(false);

    const userA = parseUserId('11111111-1111-4111-8111-111111111111');
    const parent = {
      userId: userA,
      platformId: kdp,
      coverageScope: { platformId: kdp, territory: parseTerritoryCode('US') },
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-12-31',
    };
    expect(
      validateAmendmentScopeInheritance(parent, {
        userId: userA,
        platformId: kdp,
        coverageScope: { platformId: kdp, territory: parseTerritoryCode('US'), format: 'ebook' },
        effectiveFrom: '2026-02-01',
        effectiveTo: '2026-06-30',
      }),
    ).toEqual([]);
    expect(
      validateAmendmentScopeInheritance(parent, {
        userId: userA,
        platformId: kdp,
        coverageScope: { platformId: kdp, territory: parseTerritoryCode('GB') },
        effectiveFrom: '2025-12-01',
        effectiveTo: null,
      }).length,
    ).toBeGreaterThanOrEqual(2);

    // Type guards
    expect(isProviderRole('aggregator')).toBe(true);
    expect(isBusinessModel('retail_sale')).toBe(true);
    expect(isCoverageStatus('production_supported')).toBe(true);
    expect(isContractualEligibility('public_standard')).toBe(true);
    expect(isValueKind('documented')).toBe(true);
    expect(isPlatformRegistryStatus('active')).toBe(true);
    expect(isSourceAuthorityType('official_first_party_doc')).toBe(true);
    expect(isSourceType('official_rate_card')).toBe(true);
    expect(isSourceLicensingStatus('verified_official')).toBe(true);
    expect(isFeeBasis('of_retail_list')).toBe(true);
  });
});
