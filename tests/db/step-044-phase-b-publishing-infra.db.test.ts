import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  COVERAGE_STATUSES,
  hashCanonicalJson,
  isSourceAuthoritativeForProduction,
  parsePlatformId,
  parseRouteId,
  parseTerritoryCode,
  parseUserId,
  type CoverageStatus,
  type UserId,
} from '@nimphy/domain';
import {
  ContractualConflictError,
  createDatabasePool,
  createPgCalculationRepository,
  createPgCaseRepository,
  createPgContractualAgreementRepository,
  createPgContractualAmendmentRepository,
  createPgDistributionRouteRepository,
  createPgPlatformRegistryRepository,
  createPgRulePackRepository,
  createPgSourceRegistryRepository,
  finalizeRulePublisherFunction,
  RegistryValidationError,
  runMigrations,
  verifyRulePublisherFinalization,
} from '@nimphy/persistence';
import {
  computeRulePackContentHash,
  type RulePackContentV2,
  TEST_EBOOK_STANDARD_1_0_0,
} from '@nimphy/rules';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createIsolatedTestDb,
  createManagedTestPool,
  getTestLoginCredentials,
  MIGRATIONS_DIR,
  type ManagedTestPool,
} from './test-helper';

describe('STEP-044 Phase B — Platform, Source, Route, Agreement Infrastructure & Migration 010', () => {
  let testDbUrl: string;
  let dropTestDb: () => Promise<void>;
  let adminPool: Pool;
  let appManaged: ManagedTestPool;
  let operatorManaged: ManagedTestPool;

  let userA: UserId;
  let userB: UserId;

  const platformKdp = parsePlatformId('kdp_test');
  const platformD2d = parsePlatformId('d2d_test');
  const platformKobo = parsePlatformId('kobo_test');
  const routeDirect = parseRouteId('kdp_direct_us');
  const routeAgg = parseRouteId('d2d_to_kobo');

  beforeAll(async () => {
    const isolated = await createIsolatedTestDb('step044_b');
    testDbUrl = isolated.testDbUrl;
    dropTestDb = isolated.dropTestDb;

    adminPool = createDatabasePool({ connectionString: testDbUrl });
    await runMigrations(adminPool, { migrationsDir: MIGRATIONS_DIR });
    await finalizeRulePublisherFunction(adminPool);

    const creds = getTestLoginCredentials();

    const appUrl = new URL(testDbUrl);
    appUrl.username = 'nimphy_app_login';
    appUrl.password = creds.app;
    appManaged = createManagedTestPool({
      connectionString: appUrl.toString(),
      role: 'nimphy_app',
    });

    const opUrl = new URL(testDbUrl);
    opUrl.username = 'nimphy_operator_login';
    opUrl.password = creds.operator;
    operatorManaged = createManagedTestPool({
      connectionString: opUrl.toString(),
      role: 'nimphy_operator',
    });

    const userResA = await adminPool.query<{ id: string }>(
      `INSERT INTO public.app_users (idp_subject, email) VALUES ('sub|phase_b_a', 'a@example.com') RETURNING id`,
    );
    const userResB = await adminPool.query<{ id: string }>(
      `INSERT INTO public.app_users (idp_subject, email) VALUES ('sub|phase_b_b', 'b@example.com') RETURNING id`,
    );
    userA = parseUserId(userResA.rows[0]!.id);
    userB = parseUserId(userResB.rows[0]!.id);
  });

  afterAll(async () => {
    if (appManaged) {
      await appManaged.close();
      appManaged.assertZeroErrors();
    }
    if (operatorManaged) {
      await operatorManaged.close();
      operatorManaged.assertZeroErrors();
    }
    if (adminPool) await adminPool.end();
    if (dropTestDb) await dropTestDb();
  });

  it('1. Platform Registry: stores configuration metadata without blanket platform support booleans', async () => {
    const opPlatformRepo = createPgPlatformRegistryRepository(operatorManaged.pool);
    const appPlatformRepo = createPgPlatformRegistryRepository(appManaged.pool);

    const created = await opPlatformRepo.upsertPlatform({
      platformId: platformKdp,
      displayName: 'Amazon KDP (Test)',
      ownerEntity: 'Amazon.com Services LLC',
      providerRoles: ['direct_retailer', 'pod_network'],
      supportedFormats: ['ebook', 'paperback', 'hardcover'],
      supportedTerritories: [parseTerritoryCode('US'), parseTerritoryCode('GB')],
      supportedCurrencies: ['USD', 'GBP'],
      supportedBusinessModels: ['retail_sale', 'pool_consumption'],
      configurationMetadata: { supportsVatPreDeduction: true },
    });

    expect(created.platformId).toBe(platformKdp);
    expect(created.providerRoles).toEqual(['direct_retailer', 'pod_network']);
    expect(created.configurationMetadata).toEqual({ supportsVatPreDeduction: true });

    await opPlatformRepo.upsertPlatform({
      platformId: platformD2d,
      displayName: 'Draft2Digital (Test)',
      ownerEntity: 'Draft2Digital LLC',
      providerRoles: ['aggregator'],
      supportedFormats: ['ebook', 'paperback'],
      supportedTerritories: [parseTerritoryCode('GLOBAL')],
      supportedCurrencies: ['USD'],
      supportedBusinessModels: ['aggregator_pass_through'],
    });

    await opPlatformRepo.upsertPlatform({
      platformId: platformKobo,
      displayName: 'Kobo Writing Life (Test)',
      ownerEntity: 'Rakuten Kobo Inc.',
      providerRoles: ['direct_retailer'],
      supportedFormats: ['ebook', 'audiobook'],
      supportedTerritories: [parseTerritoryCode('US'), parseTerritoryCode('IN')],
      supportedCurrencies: ['USD', 'INR'],
      supportedBusinessModels: ['retail_sale', 'pool_consumption'],
    });

    // App role can read but cannot write to platform_registry
    const readByApp = await appPlatformRepo.getPlatformById(platformKdp);
    expect(readByApp?.displayName).toBe('Amazon KDP (Test)');

    await expect(
      appPlatformRepo.upsertPlatform({
        platformId: parsePlatformId('hacked_platform'),
        displayName: 'Hacked',
        ownerEntity: 'None',
        providerRoles: ['direct_retailer'],
        supportedFormats: ['ebook'],
        supportedTerritories: [parseTerritoryCode('US')],
        supportedCurrencies: ['USD'],
        supportedBusinessModels: ['retail_sale'],
      }),
    ).rejects.toThrow(/permission denied/i);
  });

  it('2. Source Registry: enforces authority/licensing rules, separate dates, and blocks third-party production rules', async () => {
    const opSourceRepo = createPgSourceRegistryRepository(operatorManaged.pool);
    const opRouteRepo = createPgDistributionRouteRepository(operatorManaged.pool);
    const opRuleRepo = createPgRulePackRepository(operatorManaged.pool);

    // Register route first
    await opRouteRepo.upsertRoute({
      routeId: routeDirect,
      originPlatformId: platformKdp,
      downstreamPlatformId: null,
      hopChain: [platformKdp],
      businessModel: 'retail_sale',
      feeBasis: 'of_retail_list',
      coverageStatus: 'source_verified',
    });

    // Third-party source cannot claim verified_official licensing
    await expect(
      opSourceRepo.registerSource({
        platformId: platformKdp,
        authorityType: 'third_party_reference_only',
        sourceType: 'third_party_dataset',
        firstPartyUrl: null,
        licenseType: 'MIT',
        licensingStatus: 'verified_official',
        retrievedAt: '2026-12-30',
        lastVerifiedAt: '2026-12-31',
        nextReviewDueAt: '2027-03-31',
        effectiveFrom: '2026-01-01',
        effectiveTo: null,
      }),
    ).rejects.toThrow(RegistryValidationError);

    // Valid third-party reference-only dataset
    const thirdPartySource = await opSourceRepo.registerSource({
      platformId: platformKdp,
      authorityType: 'third_party_reference_only',
      sourceType: 'third_party_dataset',
      firstPartyUrl: null,
      licenseType: 'CC-BY-4.0',
      licensingStatus: 'reference_only',
      retrievedAt: '2026-12-30',
      lastVerifiedAt: '2026-12-31',
      nextReviewDueAt: '2027-03-31',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      verificationNotes: 'Community reference cross-check only',
    });
    expect(
      isSourceAuthoritativeForProduction(
        thirdPartySource.authorityType,
        thirdPartySource.licensingStatus,
      ),
    ).toBe(false);

    // Valid official first-party source
    const officialSource = await opSourceRepo.registerSource({
      platformId: platformKdp,
      authorityType: 'official_first_party_doc',
      sourceType: 'official_help_doc',
      firstPartyUrl: 'https://kdp.amazon.com/en_US/help/topic/G200634500',
      licenseType: 'first_party_public_docs',
      licensingStatus: 'verified_official',
      retrievedAt: '2026-12-30',
      lastVerifiedAt: '2026-12-31',
      nextReviewDueAt: '2027-03-31',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
    });
    expect(
      isSourceAuthoritativeForProduction(
        officialSource.authorityType,
        officialSource.licensingStatus,
      ),
    ).toBe(true);

    const v2Content: RulePackContentV2 = {
      schemaVersion: 2,
      coverage: {
        platformId: platformKdp,
        routeId: routeDirect,
        territory: parseTerritoryCode('US'),
        format: 'audiobook',
        currency: 'INR',
        variantKey: 'default',
        businessModel: 'retail_sale',
        contractualEligibility: 'public_standard',
      },
      route: {
        routeId: routeDirect,
        hopChain: [platformKdp],
        feeBasis: 'of_retail_list',
      },
      rounding: { mode: 'round_half_up', point: 'per_unit' },
      royaltyFormula: {
        kind: 'direct_retail_rate',
        rateDecimal: '0.70',
        calculationBasis: 'of_tax_excluded_list',
        deliveryDeductionFactorDecimal: '0',
      },
      taxAndDeductionPolicy: { vatHandling: 'none' },
      eligibility: {
        contractualEligibility: 'public_standard',
        requiresExclusivity: false,
        minListPriceMinor: 100,
        maxListPriceMinor: 100000,
        minPages: null,
        maxPages: null,
      },
    };
    const v2Hash = computeRulePackContentHash(v2Content);

    // Third-party source is rejected by nimphy_publish_rule_pack_v2
    await expect(
      opRuleRepo.publishRulePackV2({
        packKey: 'TEST_V2_THIRD_PARTY_BLOCKED',
        version: '1.0.0',
        marketplace: 'kdp_us',
        platformId: platformKdp,
        routeId: routeDirect,
        territory: parseTerritoryCode('US'),
        format: 'audiobook',
        currency: 'INR',
        businessModel: 'retail_sale',
        variantKey: 'default',
        eligibilityMode: 'public_standard',
        effectiveFrom: '2026-01-01',
        effectiveTo: null,
        content: v2Content as unknown as Record<string, unknown>,
        contentHash: v2Hash,
        sourceId: thirdPartySource.sourceId,
        sourceRef: 'community-json',
        sourceRetrievedAt: '2026-12-30',
      }),
    ).rejects.toThrow(/cannot authorize production v2 Rule Packs/i);

    // Official source succeeds (and tests widened format='audiobook' + currency='INR')
    const publishedV2 = await opRuleRepo.publishRulePackV2({
      packKey: 'TEST_V2_OFFICIAL_AUDIO_INR',
      version: '1.0.0',
      marketplace: 'kdp_us',
      platformId: platformKdp,
      routeId: routeDirect,
      territory: parseTerritoryCode('US'),
      format: 'audiobook',
      currency: 'INR',
      businessModel: 'retail_sale',
      variantKey: 'default',
      eligibilityMode: 'public_standard',
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      content: v2Content as unknown as Record<string, unknown>,
      contentHash: v2Hash,
      sourceId: officialSource.sourceId,
      sourceRef: 'https://kdp.amazon.com/en_US/help/topic/G200634500',
      sourceRetrievedAt: '2026-12-30',
    });
    expect(publishedV2.schemaVersion).toBe(2);
    expect(publishedV2.format).toBe('audiobook');
    expect(publishedV2.currency).toBe('INR');

    // Referenced source_registry row cannot be mutated on historical fields
    await expect(
      adminPool.query(
        `UPDATE public.source_registry SET retrieved_at = '2026-01-02' WHERE source_id = $1`,
        [officialSource.sourceId],
      ),
    ).rejects.toThrow(/immutable once referenced/i);

    // Selection query finds the published v2 pack
    const appRuleRepo = createPgRulePackRepository(appManaged.pool);
    const found = await appRuleRepo.findRulePacksV2ByCriteria({
      platformId: platformKdp,
      routeId: routeDirect,
      territory: parseTerritoryCode('US'),
      format: 'audiobook',
      currency: 'INR',
      asOf: '2026-06-01',
    });
    expect(found).toHaveLength(1);
    expect(found[0]?.id).toBe(publishedV2.id);

    // v1 selector never returns v2 packs (even if marketplace/format/currency could overlap)
    const v1LookupOfV2 = await appRuleRepo.findRulePacksByCriteria({
      marketplace: publishedV2.marketplace,
      format: 'ebook',
      currency: 'USD',
      asOf: '2026-06-01',
    });
    expect(v1LookupOfV2.some((p) => p.id === publishedV2.id)).toBe(false);

    // Demoting published v2 pack from production_supported -> pending_verification succeeds,
    // excludes it from default v2 selection, and blocks re-promotion to production_supported.
    await adminPool.query(
      `UPDATE public.rule_packs SET coverage_status = 'pending_verification' WHERE id = $1`,
      [publishedV2.id],
    );
    const afterDemote = await appRuleRepo.findRulePacksV2ByCriteria({
      platformId: platformKdp,
      routeId: routeDirect,
      territory: parseTerritoryCode('US'),
      format: 'audiobook',
      currency: 'INR',
      asOf: '2026-06-01',
    });
    expect(afterDemote).toHaveLength(0);

    await expect(
      adminPool.query(
        `UPDATE public.rule_packs SET coverage_status = 'production_supported' WHERE id = $1`,
        [publishedV2.id],
      ),
    ).rejects.toThrow(/coverage_status/i);
  });

  it('3. Distribution Routes: enforces DAG acyclicity, hop limits, fee basis, and all 6 coverage states', async () => {
    const opRouteRepo = createPgDistributionRouteRepository(operatorManaged.pool);

    // Cycle rejected at repository boundary
    await expect(
      opRouteRepo.upsertRoute({
        routeId: parseRouteId('cyclic_route'),
        originPlatformId: platformD2d,
        downstreamPlatformId: platformKobo,
        hopChain: [platformD2d, platformKobo, platformD2d],
        businessModel: 'aggregator_pass_through',
        feeBasis: 'of_retail_list',
      }),
    ).rejects.toThrow(RegistryValidationError);

    // Cycle rejected at SQL trigger level even if bypassing repository
    await expect(
      adminPool.query(
        `INSERT INTO public.distribution_routes (route_id, origin_platform_id, downstream_platform_id, hop_chain, hop_count, business_model, fee_basis)
         VALUES ('sql_cyclic_route', $1, $2, ARRAY[$1, $2, $1, $2], 4, 'aggregator_pass_through', 'of_retail_list')`,
        [platformD2d, platformKobo],
      ),
    ).rejects.toThrow(/cycle/i);

    // Valid multi-hop aggregator route
    const aggRoute = await opRouteRepo.upsertRoute({
      routeId: routeAgg,
      originPlatformId: platformD2d,
      downstreamPlatformId: platformKobo,
      hopChain: [platformD2d, platformKobo],
      businessModel: 'aggregator_pass_through',
      feeBasis: 'of_retail_list',
      coverageStatus: 'discovered',
    });
    expect(aggRoute.hopCount).toBe(2);

    // All 6 ADR-030 coverage statuses are preserved
    for (const status of COVERAGE_STATUSES) {
      const updated = await opRouteRepo.updateRouteCoverageStatus(
        routeAgg,
        status as CoverageStatus,
      );
      expect(updated.coverageStatus).toBe(status);
    }
  });

  it('4. Contractual Agreements & Amendments: enforces tenant isolation, scope inheritance, immutability, and overlap conflicts', async () => {
    const appAgreementRepo = createPgContractualAgreementRepository(appManaged.pool);
    const appAmendmentRepo = createPgContractualAmendmentRepository(appManaged.pool);

    const agrA = await appAgreementRepo.createAgreement({
      userId: userA,
      platformId: platformKdp,
      agreementKey: 'AGR-A-1',
      agreementVersion: 1,
      verificationStatus: 'verified',
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-12-31',
      coverageScope: {
        platformId: platformKdp,
        territory: parseTerritoryCode('US'),
        format: 'ebook',
      },
      terms: { royaltyRateDecimal: '0.75' },
      contentHash: hashCanonicalJson({ royaltyRateDecimal: '0.75' }),
      sourceRef: 'signed-contract-a.pdf',
    });

    // Tenant isolation: User B cannot read User A's agreement
    expect(await appAgreementRepo.getAgreementByIdForUser(userB, agrA.id)).toBeNull();
    expect(await appAgreementRepo.listAgreementsForUser(userB)).toEqual([]);

    // Tenant isolation: User B cannot create an amendment referencing User A's agreement
    await expect(
      appAmendmentRepo.createAmendment({
        userId: userB,
        agreementId: agrA.id,
        platformId: platformKdp,
        amendmentKey: 'AMD-CROSS-TENANT',
        amendmentVersion: 1,
        verificationStatus: 'verified',
        effectiveFrom: '2026-02-01',
        effectiveTo: '2026-06-30',
        coverageScope: {
          platformId: platformKdp,
          territory: parseTerritoryCode('US'),
          format: 'ebook',
        },
        terms: { royaltyRateDecimal: '0.80' },
        contentHash: hashCanonicalJson({ royaltyRateDecimal: '0.80' }),
        executedEvidenceRef: 'cross-tenant.pdf',
      }),
    ).rejects.toThrow(RegistryValidationError);

    // Overlapping verified agreement for User A fails deterministically
    await expect(
      appAgreementRepo.createAgreement({
        userId: userA,
        platformId: platformKdp,
        agreementKey: 'AGR-A-CONFLICT',
        agreementVersion: 1,
        verificationStatus: 'verified',
        effectiveFrom: '2026-06-01',
        effectiveTo: null,
        coverageScope: {
          platformId: platformKdp,
          territory: parseTerritoryCode('US'),
          format: 'ebook',
        },
        terms: { royaltyRateDecimal: '0.78' },
        contentHash: hashCanonicalJson({ royaltyRateDecimal: '0.78' }),
        sourceRef: 'conflict.pdf',
      }),
    ).rejects.toThrow(ContractualConflictError);

    // Amendment widening parent scope (changing territory from US to GB) is rejected
    await expect(
      appAmendmentRepo.createAmendment({
        userId: userA,
        agreementId: agrA.id,
        platformId: platformKdp,
        amendmentKey: 'AMD-WIDEN-SCOPE',
        amendmentVersion: 1,
        verificationStatus: 'verified',
        effectiveFrom: '2026-02-01',
        effectiveTo: '2026-06-30',
        coverageScope: {
          platformId: platformKdp,
          territory: parseTerritoryCode('GB'),
          format: 'ebook',
        },
        terms: { royaltyRateDecimal: '0.80' },
        contentHash: hashCanonicalJson({ royaltyRateDecimal: '0.80' }),
        executedEvidenceRef: 'widen.pdf',
      }),
    ).rejects.toThrow(RegistryValidationError);

    // Valid scoped amendment inheriting parent constraints succeeds
    const amdA = await appAmendmentRepo.createAmendment({
      userId: userA,
      agreementId: agrA.id,
      platformId: platformKdp,
      amendmentKey: 'AMD-A-1',
      amendmentVersion: 1,
      verificationStatus: 'verified',
      effectiveFrom: '2026-02-01',
      effectiveTo: '2026-06-30',
      coverageScope: {
        platformId: platformKdp,
        territory: parseTerritoryCode('US'),
        format: 'ebook',
        currency: 'USD',
      },
      terms: { royaltyRateDecimal: '0.80' },
      contentHash: hashCanonicalJson({ royaltyRateDecimal: '0.80' }),
      executedEvidenceRef: 'amendment-a-1.pdf',
    });
    expect(amdA.agreementId).toBe(agrA.id);

    // Overlapping verified amendment fails deterministically
    await expect(
      appAmendmentRepo.createAmendment({
        userId: userA,
        agreementId: agrA.id,
        platformId: platformKdp,
        amendmentKey: 'AMD-A-CONFLICT',
        amendmentVersion: 1,
        verificationStatus: 'verified',
        effectiveFrom: '2026-03-01',
        effectiveTo: '2026-05-01',
        coverageScope: {
          platformId: platformKdp,
          territory: parseTerritoryCode('US'),
          format: 'ebook',
          currency: 'USD',
        },
        terms: { royaltyRateDecimal: '0.82' },
        contentHash: hashCanonicalJson({ royaltyRateDecimal: '0.82' }),
        executedEvidenceRef: 'conflict-amd.pdf',
      }),
    ).rejects.toThrow(ContractualConflictError);

    // Verified agreement terms are immutable in SQL
    await expect(
      adminPool.query(
        `UPDATE public.contractual_agreements SET terms = '{"royaltyRateDecimal":"0.99"}'::jsonb WHERE id = $1`,
        [agrA.id],
      ),
    ).rejects.toThrow(/immutable/i);
  });

  it('5. Populated-DB Migration 001–009 -> 010: preserves v1 rule_packs, calculation_runs, ADR-024 pinning, and ADR-026 security', async () => {
    const isolated = await createIsolatedTestDb('step044_populated');
    const popAdminPool = createDatabasePool({ connectionString: isolated.testDbUrl });
    const tmpMigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimphy-mig-009-'));

    try {
      // 1. Copy only 001..009 and run them
      for (let v = 1; v <= 9; v++) {
        const prefix = String(v).padStart(3, '0') + '_';
        const match = fs.readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith(prefix));
        if (!match) throw new Error(`Missing migration ${prefix}`);
        fs.copyFileSync(path.join(MIGRATIONS_DIR, match), path.join(tmpMigDir, match));
      }
      await runMigrations(popAdminPool, { migrationsDir: tmpMigDir });
      await finalizeRulePublisherFunction(popAdminPool);

      const creds = getTestLoginCredentials();
      const opUrl = new URL(isolated.testDbUrl);
      opUrl.username = 'nimphy_operator_login';
      opUrl.password = creds.operator;
      const opManaged = createManagedTestPool({
        connectionString: opUrl.toString(),
        role: 'nimphy_operator',
      });

      const appUrl = new URL(isolated.testDbUrl);
      appUrl.username = 'nimphy_app_login';
      appUrl.password = creds.app;
      const popAppManaged = createManagedTestPool({
        connectionString: appUrl.toString(),
        role: 'nimphy_app',
      });

      try {
        // 2. Populate v1 rule_pack, user, case, revision, ADR-024 pin, and calculation_run
        const opRuleRepo = createPgRulePackRepository(opManaged.pool);
        const v1Pack = await opRuleRepo.publishRulePack({
          packKey: TEST_EBOOK_STANDARD_1_0_0.packKey,
          version: TEST_EBOOK_STANDARD_1_0_0.version,
          marketplace: TEST_EBOOK_STANDARD_1_0_0.marketplace,
          format: TEST_EBOOK_STANDARD_1_0_0.format,
          currency: TEST_EBOOK_STANDARD_1_0_0.currency,
          effectiveFrom: TEST_EBOOK_STANDARD_1_0_0.effectiveFrom,
          effectiveTo: TEST_EBOOK_STANDARD_1_0_0.effectiveTo,
          content: TEST_EBOOK_STANDARD_1_0_0.content as unknown as Record<string, unknown>,
          contentHash: TEST_EBOOK_STANDARD_1_0_0.contentHash,
          sourceRef: TEST_EBOOK_STANDARD_1_0_0.sourceRef,
          sourceRetrievedAt: TEST_EBOOK_STANDARD_1_0_0.sourceRetrievedAt,
        });

        const uRes = await popAdminPool.query<{ id: string }>(
          `INSERT INTO public.app_users (idp_subject, email) VALUES ('sub|pop_v1', 'pop@example.com') RETURNING id`,
        );
        const popUserId = parseUserId(uRes.rows[0]!.id);
        const caseRepo = createPgCaseRepository(popAppManaged.pool);
        const bizCase = await caseRepo.createCase({
          userId: popUserId,
          title: 'Populated v1 Case',
          actorUserId: popUserId,
          correlationId: 'corr-pop-1',
        });
        const rev = await caseRepo.saveRevision({
          userId: popUserId,
          caseId: bizCase.id,
          inputs: { listPriceMinor: 499 },
          inputsSchemaVersion: 1,
          inputsHash: hashCanonicalJson({ listPriceMinor: 499 }),
          actorUserId: popUserId,
          correlationId: 'corr-pop-2',
        });

        const calcRepo = createPgCalculationRepository(popAppManaged.pool);
        await calcRepo.pinRulePackSelection({
          revisionId: rev.id,
          rulePackId: v1Pack.id,
          selectedAsOf: '2026-06-01',
        });
        const reqHash = hashCanonicalJson({ listPriceMinor: 499 });
        const resHash = hashCanonicalJson({ netMinor: 349 });
        await calcRepo.insertCalculationRunIfAbsent({
          revisionId: rev.id,
          rulePackId: v1Pack.id,
          engineVersion: '0.2.0',
          requestParamsHash: reqHash,
          scenarioParams: { listPriceMinor: 499 },
          results: { netMinor: 349 },
          trace: { steps: [] },
          resultsHash: resHash,
          actorUserId: popUserId,
          correlationId: 'corr-pop-3',
        });

        // 3. Upgrade populated DB with Migration 010 and finalize ADR-026
        const upgradeReport = await runMigrations(popAdminPool, { migrationsDir: MIGRATIONS_DIR });
        expect(upgradeReport.appliedCount).toBe(1);
        expect(upgradeReport.migrations.find((m) => m.version === 10)?.status).toBe('applied');

        await finalizeRulePublisherFunction(popAdminPool);
        await verifyRulePublisherFinalization(popAdminPool);

        // 4. Verify historical v1 data and ADR-024 pinning remain intact, and v1 is NOT falsely classified as production_supported
        const reloadedPack = await popAppManaged.pool.query(
          `SELECT schema_version, platform_id, route_id, source_id, territory, business_model, variant_key, coverage_status, content_hash
           FROM public.rule_packs WHERE id = $1`,
          [v1Pack.id],
        );
        expect(reloadedPack.rows[0]).toEqual({
          schema_version: 1,
          platform_id: null,
          route_id: null,
          source_id: null,
          territory: 'GLOBAL',
          business_model: 'retail_sale',
          variant_key: 'default',
          coverage_status: 'pending_verification',
          content_hash: v1Pack.contentHash,
        });

        const reloadedRunCols = await popAppManaged.pool.query(
          `SELECT execution_manifest, fx_snapshot_hash, contractual_agreement_id, contractual_amendment_id
           FROM public.calculation_runs WHERE revision_id = $1`,
          [rev.id],
        );
        expect(reloadedRunCols.rows[0]).toEqual({
          execution_manifest: null,
          fx_snapshot_hash: null,
          contractual_agreement_id: null,
          contractual_amendment_id: null,
        });

        const pinnedId = await calcRepo.getPinnedRulePackId(rev.id);
        expect(pinnedId).toBe(v1Pack.id);

        const reloadedRun = await calcRepo.findRunByRequestIdentity({
          revisionId: rev.id,
          engineVersion: '0.2.0',
          requestParamsHash: reqHash,
        });
        expect(reloadedRun?.run.resultsHash).toBe(resHash);

        // v1 selection still resolves historical v1 packs without requiring production_supported
        const popAppRuleRepo = createPgRulePackRepository(popAppManaged.pool);
        const v1Selected = await popAppRuleRepo.findRulePacksByCriteria({
          marketplace: TEST_EBOOK_STANDARD_1_0_0.marketplace,
          format: TEST_EBOOK_STANDARD_1_0_0.format,
          currency: TEST_EBOOK_STANDARD_1_0_0.currency,
          asOf: '2026-06-01',
        });
        expect(v1Selected.some((p) => p.id === v1Pack.id)).toBe(true);

        // 5. Verify v1 publishing still works after Migration 010 and also receives pending_verification
        const v1Pack2 = await opRuleRepo.publishRulePack({
          packKey: 'TEST_V1_POST_010',
          version: '1.0.0',
          marketplace: TEST_EBOOK_STANDARD_1_0_0.marketplace,
          format: TEST_EBOOK_STANDARD_1_0_0.format,
          currency: TEST_EBOOK_STANDARD_1_0_0.currency,
          effectiveFrom: '2026-01-01',
          effectiveTo: null,
          content: TEST_EBOOK_STANDARD_1_0_0.content as unknown as Record<string, unknown>,
          contentHash: TEST_EBOOK_STANDARD_1_0_0.contentHash,
          sourceRef: 'post-010-v1',
          sourceRetrievedAt: '2026-12-31',
        });
        expect(v1Pack2.packKey).toBe('TEST_V1_POST_010');

        const reloadedPack2 = await popAppManaged.pool.query(
          `SELECT schema_version, coverage_status FROM public.rule_packs WHERE id = $1`,
          [v1Pack2.id],
        );
        expect(reloadedPack2.rows[0]).toEqual({
          schema_version: 1,
          coverage_status: 'pending_verification',
        });

        // Legacy v1 records cannot be promoted to production_supported (blocked by trigger & check constraint)
        await expect(
          popAdminPool.query(
            `UPDATE public.rule_packs SET coverage_status = 'production_supported' WHERE id = $1`,
            [v1Pack.id],
          ),
        ).rejects.toThrow(/coverage_status|rule_packs_production_supported_evidence_chk/i);

        await expect(
          popAdminPool.query(
            `INSERT INTO public.rule_packs (
               pack_key, version, marketplace, format, currency, effective_from, effective_to,
               content, content_hash, source_ref, source_retrieved_at, status, schema_version, coverage_status
             ) VALUES (
               'TEST_V1_FAKE_PROD', '1.0.0', 'AMAZON_US', 'ebook', 'USD', '2026-01-01', NULL,
               '{"rounding":{},"royalty":{},"limits":{}}'::jsonb, 'sha256:${'1'.repeat(64)}',
               'fake', '2026-01-01', 'published', 1, 'production_supported'
             )`,
          ),
        ).rejects.toThrow(/rule_packs_production_supported_evidence_chk/i);

        // 6. Verify nimphy_app cannot invoke nimphy_publish_rule_pack_v2 directly (ADR-026)
        await expect(
          popAppManaged.pool.query(
            `SELECT * FROM public.nimphy_publish_rule_pack_v2(
               'HACK', '1.0.0', 'm', 'p', 'r', 'US', 'ebook', 'USD', 'retail_sale', 'default', 'public_standard',
               '{}'::jsonb, 'production_supported', '2026-01-01'::date, NULL, '{}'::jsonb, 'sha256:${'0'.repeat(64)}',
               '00000000-0000-4000-8000-000000000000'::uuid, 'ref', '2026-01-01'::date
             )`,
          ),
        ).rejects.toThrow(/permission denied/i);
      } finally {
        await popAppManaged.close();
        await opManaged.close();
      }
    } finally {
      fs.rmSync(tmpMigDir, { recursive: true, force: true });
      await popAdminPool.end();
      await isolated.dropTestDb();
    }
  });
});
