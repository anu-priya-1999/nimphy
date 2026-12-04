import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashCanonicalJson, parseUserId } from '@nimphy/domain';
import {
  createDatabasePool,
  createPgCalculationRepository,
  createPgCaseRepository,
  createPgRulePackRepository,
  finalizeRulePublisherFunction,
  runMigrations,
  verifyRulePublisherFinalization,
  withTransaction,
} from '@nimphy/persistence';
import {
  computeRulePackContentHash,
  parseRulePack,
  TEST_EBOOK_STANDARD_1_0_0,
} from '@nimphy/rules';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runCalculationUseCase } from '../../apps/web/lib/calculations/use-cases';
import { validateRunCalculationBody } from '../../apps/web/lib/calculations/validation';
import {
  publishRulePackArtifact,
  publishRulePackWithOperatorPool,
} from '../../apps/web/lib/rules/publisher';
import {
  createIsolatedTestDb,
  createManagedTestPool,
  getTestLoginCredentials,
  MIGRATIONS_DIR,
  type ManagedTestPool,
} from './test-helper';

describe('STEP-013 — Migration 003, DBA Finalization, Operator Publishing & Calculation Concurrency', () => {
  let testDbUrl: string;
  let dropTestDb: () => Promise<void>;
  let adminPool: Pool;
  let appManaged: ManagedTestPool;
  let operatorManaged: ManagedTestPool;
  let operatorRawManaged: ManagedTestPool;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDb('step013');
    testDbUrl = isolated.testDbUrl;
    dropTestDb = isolated.dropTestDb;

    adminPool = createDatabasePool({ connectionString: testDbUrl });
    await runMigrations(adminPool, { migrationsDir: MIGRATIONS_DIR });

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
    operatorRawManaged = createManagedTestPool({
      connectionString: opUrl.toString(),
    });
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
    if (operatorRawManaged) {
      await operatorRawManaged.close();
      operatorRawManaged.assertZeroErrors();
    }
    if (adminPool) await adminPool.end();
    if (dropTestDb) await dropTestDb();
  });

  it('aborts Migration 003 fail-closed when rule_packs has existing historical rows', async () => {
    const isolated = await createIsolatedTestDb('s13_hist');
    const histAdminPool = createDatabasePool({ connectionString: isolated.testDbUrl });
    const tmpMigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimphy-mig-012-'));
    try {
      // Apply only migrations 001 and 002 using a temporary directory
      fs.copyFileSync(
        path.join(MIGRATIONS_DIR, '001_initial_schema.sql'),
        path.join(tmpMigDir, '001_initial_schema.sql'),
      );
      fs.copyFileSync(
        path.join(MIGRATIONS_DIR, '002_idempotency_keys.sql'),
        path.join(tmpMigDir, '002_idempotency_keys.sql'),
      );
      await runMigrations(histAdminPool, { migrationsDir: tmpMigDir });

      await histAdminPool.query(`
        INSERT INTO public.rule_packs (pack_key, version, effective_from, content, content_hash, source_ref, source_retrieved_at, status)
        VALUES ('HIST_PACK', '1.0.0', '2026-01-01', '{}', 'sha256:0000000000000000000000000000000000000000000000000000000000000000', 'Hist', '2026-01-01', 'published');
      `);

      await expect(runMigrations(histAdminPool, { migrationsDir: MIGRATIONS_DIR })).rejects.toThrow(
        /Migration 003 aborted/i,
      );
    } finally {
      fs.rmSync(tmpMigDir, { recursive: true, force: true });
      await histAdminPool.end();
      await isolated.dropTestDb();
    }
  });

  it('enforces pre-finalization denial, DBA finalization ownership/ACL, and post-finalization operator publishing', async () => {
    const opRepoBefore = createPgRulePackRepository(operatorManaged.pool);

    // 1. Before finalization: nimphy_operator cannot execute nimphy_publish_rule_pack
    await expect(
      publishRulePackArtifact(
        { rulePackRepo: opRepoBefore },
        { artifact: TEST_EBOOK_STANDARD_1_0_0 },
      ),
    ).rejects.toThrow(/permission denied/i);

    // 2. nimphy_app cannot execute nimphy_publish_rule_pack or write to rule_packs
    const appRepo = createPgRulePackRepository(appManaged.pool);
    await expect(
      publishRulePackArtifact({ rulePackRepo: appRepo }, { artifact: TEST_EBOOK_STANDARD_1_0_0 }),
    ).rejects.toThrow(/permission denied/i);
    await expect(
      appManaged.pool.query(
        `INSERT INTO public.rule_packs (pack_key, version, marketplace, format, currency, effective_from, content, content_hash, source_ref, source_retrieved_at, status)
         VALUES ('x', '1.0.0', 'M', 'ebook', 'USD', '2026-01-01', '{}', 'sha256:0000000000000000000000000000000000000000000000000000000000000000', 's', '2026-01-01', 'published')`,
      ),
    ).rejects.toThrow(/permission denied/i);

    // 3. nimphy_operator cannot write directly to rule_packs or assume nimphy_rule_publisher / nimphy_migrator
    await expect(
      operatorManaged.pool.query(
        `INSERT INTO public.rule_packs (pack_key, version, marketplace, format, currency, effective_from, content, content_hash, source_ref, source_retrieved_at, status)
         VALUES ('x', '1.0.0', 'M', 'ebook', 'USD', '2026-01-01', '{}', 'sha256:0000000000000000000000000000000000000000000000000000000000000000', 's', '2026-01-01', 'published')`,
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(operatorRawManaged.pool.query('SET ROLE nimphy_rule_publisher;')).rejects.toThrow(
      /permission denied/i,
    );
    await expect(operatorRawManaged.pool.query('SET ROLE nimphy_migrator;')).rejects.toThrow(
      /permission denied/i,
    );

    // 4. Non-superuser cannot run DBA finalization
    await expect(finalizeRulePublisherFunction(operatorManaged.pool)).rejects.toThrow(/SUPERUSER/i);

    // 5. Execute privileged DBA finalization as superuser
    await finalizeRulePublisherFunction(adminPool);
    await verifyRulePublisherFinalization(adminPool);

    // 6. nimphy_operator_login WITHOUT SET ROLE still cannot execute
    const rawOpRepo = createPgRulePackRepository(operatorRawManaged.pool);
    await expect(
      publishRulePackArtifact({ rulePackRepo: rawOpRepo }, { artifact: TEST_EBOOK_STANDARD_1_0_0 }),
    ).rejects.toThrow(/permission denied/i);

    // 7. SQL defense-in-depth guards reject invalid metadata/content even as nimphy_operator
    await expect(
      operatorManaged.pool.query(
        `SELECT * FROM public.nimphy_publish_rule_pack(
           'BAD_STATUS', '1.0.0', 'TEST_MARKETPLACE', 'ebook', 'USD',
           '2026-01-01', NULL, '{"rounding":{},"royalty":{},"limits":{}}'::jsonb,
           'sha256:0000000000000000000000000000000000000000000000000000000000000000',
           'Source', '2026-01-01', 'draft', NULL
         )`,
      ),
    ).rejects.toThrow(/Only published Rule Packs/i);

    // 8. Valid publication via operator pool succeeds and writes 1 audit event
    const opUrl = new URL(testDbUrl);
    opUrl.username = 'nimphy_operator_login';
    opUrl.password = getTestLoginCredentials().operator;

    const firstPub = await publishRulePackWithOperatorPool({
      connectionString: opUrl.toString(),
      artifact: TEST_EBOOK_STANDARD_1_0_0,
      correlationId: 'corr-op-pub-1',
    });
    expect(firstPub.record.packKey).toBe(TEST_EBOOK_STANDARD_1_0_0.packKey);

    // 9. Duplicate identical publication is a no-op (same id, 1 audit event total)
    const secondPub = await publishRulePackWithOperatorPool({
      connectionString: opUrl.toString(),
      artifact: TEST_EBOOK_STANDARD_1_0_0,
      correlationId: 'corr-op-pub-2',
    });
    expect(secondPub.record.id).toBe(firstPub.record.id);

    const auditRes = await adminPool.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt FROM public.audit_log WHERE action = 'rule_pack.published'`,
    );
    expect(auditRes.rows[0]?.cnt).toBe('1');

    // 10. Conflicting metadata for same (pack_key, version) fails closed
    const conflictingPack = {
      ...TEST_EBOOK_STANDARD_1_0_0,
      sourceRef: 'Tampered Source Ref',
    };
    await expect(
      publishRulePackWithOperatorPool({
        connectionString: opUrl.toString(),
        artifact: conflictingPack,
      }),
    ).rejects.toThrow(/Conflicting Rule Pack artifact/i);

    // 11. Concurrent identical publications for a new pack create 1 row and 1 audit event
    const concurrentPack = {
      ...TEST_EBOOK_STANDARD_1_0_0,
      id: '550e8400-e29b-41d4-a716-446655440099',
      packKey: 'TEST_CONCURRENT_EBOOK',
      version: '1.0.0',
    };
    const concurrentResults = await Promise.all(
      Array.from({ length: 4 }, () =>
        publishRulePackWithOperatorPool({
          connectionString: opUrl.toString(),
          artifact: concurrentPack,
        }),
      ),
    );
    const uniqueIds = new Set(concurrentResults.map((r) => r.record.id));
    expect(uniqueIds.size).toBe(1);

    const concurrentAudit = await adminPool.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt
       FROM public.audit_log
       WHERE action = 'rule_pack.published' AND details->>'pack_key' = 'TEST_CONCURRENT_EBOOK'`,
    );
    expect(concurrentAudit.rows[0]?.cnt).toBe('1');
  });

  it('enforces calculation idempotency, concurrent race convergence, selection immutability, and retired-pack stability', async () => {
    // Provision user, case, and revision via PgCaseRepository under nimphy_app
    const userRes = await adminPool.query<{ id: string }>(
      `INSERT INTO public.app_users (idp_subject, email) VALUES ('clerk|s13_user', 's13@example.com') RETURNING id`,
    );
    const userId = parseUserId(userRes.rows[0]!.id);
    const caseRepo = createPgCaseRepository(appManaged.pool);
    const createdCase = await caseRepo.createCase({
      userId,
      title: 'STEP-013 Concurrency Case',
      correlationId: 'corr-case-1',
    });

    const inputs: Record<string, unknown> = {
      marketplace: 'TEST_MARKETPLACE',
      format: 'ebook',
      fileSizeMb: '2',
      listPrice: {
        value: { amountMinor: 499, currency: 'USD' },
        provenance: 'user_input',
      },
      fixedCosts: [
        {
          label: 'Editing',
          value: { amountMinor: 90000, currency: 'USD' },
          provenance: 'user_input',
        },
      ],
      scenarios: {
        low: { units: 100, listPriceMinor: 299, costVariancePercent: '0' },
        base: { units: 500, listPriceMinor: 499, costVariancePercent: '0' },
        high: { units: 1200, listPriceMinor: 999, costVariancePercent: '0' },
      },
    };

    const rev = await caseRepo.saveRevision({
      userId,
      caseId: createdCase.id,
      inputs,
      inputsSchemaVersion: 1,
      inputsHash: hashCanonicalJson(inputs),
      correlationId: 'corr-rev-1',
    });
    expect(rev).not.toBeNull();

    const rulePackRepo = createPgRulePackRepository(appManaged.pool);
    const calcRepo = createPgCalculationRepository(appManaged.pool);
    const validated = validateRunCalculationBody({
      sensitivityDrivers: [
        { driver: 'units', perturbation: 100 },
        { driver: 'listPriceMinor', perturbation: 100 },
        { driver: 'costVariancePercent', perturbation: '10' },
      ],
    });

    const runOnce = (correlationId: string) =>
      runCalculationUseCase(
        {
          caseRepo,
          rulePackRepo,
          calcRepo,
          runInTransaction: (fn) =>
            withTransaction(appManaged.pool, (client) => fn(createPgCalculationRepository(client))),
        },
        {
          userId,
          caseId: createdCase.id,
          revisionNo: rev!.revisionNo,
          validated,
          correlationId,
        },
      );

    // 1. Concurrent identical calculations converge on 1 run and 1 audit event
    const concurrentRuns = await Promise.all([
      runOnce('corr-conc-1'),
      runOnce('corr-conc-2'),
      runOnce('corr-conc-3'),
      runOnce('corr-conc-4'),
    ]);

    const runIds = new Set(concurrentRuns.map((r) => r.runId));
    const hashes = new Set(concurrentRuns.map((r) => r.resultsHash));
    expect(runIds.size).toBe(1);
    expect(hashes.size).toBe(1);

    const runAuditCount = await adminPool.query<{ cnt: string }>(
      `SELECT count(*)::text AS cnt
       FROM public.audit_log
       WHERE action = 'calculation.run_completed' AND details->>'revision_id' = $1`,
      [rev!.id],
    );
    expect(runAuditCount.rows[0]?.cnt).toBe('1');

    // 2. revision_rule_pack_selections is immutable to UPDATE and direct DELETE
    await expect(
      adminPool.query(
        `UPDATE public.revision_rule_pack_selections SET selected_as_of = '2026-01-01' WHERE revision_id = $1`,
        [rev!.id],
      ),
    ).rejects.toThrow(/immutable/i);
    await expect(
      adminPool.query(`DELETE FROM public.revision_rule_pack_selections WHERE revision_id = $1`, [
        rev!.id,
      ]),
    ).rejects.toThrow(/purge procedure/i);

    // 3. Retire the pinned Rule Pack; a new parameter set on the same revision still uses the pinned retired pack
    const pinnedPackId = await calcRepo.getPinnedRulePackId(rev!.id);
    expect(pinnedPackId).not.toBeNull();
    await adminPool.query(`UPDATE public.rule_packs SET status = 'retired' WHERE id = $1`, [
      pinnedPackId,
    ]);

    const validated2 = validateRunCalculationBody({
      sensitivityDrivers: [{ driver: 'units', perturbation: 50 }],
    });
    const secondRun = await runCalculationUseCase(
      {
        caseRepo,
        rulePackRepo,
        calcRepo,
        runInTransaction: (fn) =>
          withTransaction(appManaged.pool, (client) => fn(createPgCalculationRepository(client))),
      },
      {
        userId,
        caseId: createdCase.id,
        revisionNo: rev!.revisionNo,
        validated: validated2,
        correlationId: 'corr-retired-pinned',
      },
    );
    expect(secondRun.runId).not.toBe(concurrentRuns[0]!.runId);
    expect(secondRun.ruleRef.id).toBe(pinnedPackId);
  });

  it('discards losing calculation, reloads winning Rule Pack by ID, and persists only winning selection and runs on two-pack race', async () => {
    const opUrl = new URL(testDbUrl);
    opUrl.username = 'nimphy_operator_login';
    opUrl.password = getTestLoginCredentials().operator;

    const raceMarketplace = 'TEST_MARKETPLACE_RACE';
    const pack1Artifact = parseRulePack({
      ...TEST_EBOOK_STANDARD_1_0_0,
      id: '550e8400-e29b-41d4-a716-446655440101',
      packKey: 'TEST_RACE_EBOOK',
      version: '1.0.0',
      marketplace: raceMarketplace,
    });
    const winningContent = {
      ...TEST_EBOOK_STANDARD_1_0_0.content,
      royalty: {
        tiers: TEST_EBOOK_STANDARD_1_0_0.content.royalty.tiers.map((t) =>
          t.name === 'standard_mid' ? { ...t, royaltyRateDecimal: '0.65' } : t,
        ),
      },
    };
    const pack2Artifact = parseRulePack({
      ...TEST_EBOOK_STANDARD_1_0_0,
      id: '550e8400-e29b-41d4-a716-446655440102',
      packKey: 'TEST_RACE_EBOOK',
      version: '2.0.0',
      marketplace: raceMarketplace,
      content: winningContent,
      contentHash: computeRulePackContentHash(winningContent),
    });

    const pub1 = await publishRulePackWithOperatorPool({
      connectionString: opUrl.toString(),
      artifact: pack1Artifact,
      correlationId: 'corr-race-pub-1',
    });

    const userRes = await adminPool.query<{ id: string }>(
      `INSERT INTO public.app_users (idp_subject, email) VALUES ('clerk|s13_race_user', 's13race@example.com') RETURNING id`,
    );
    const userId = parseUserId(userRes.rows[0]!.id);
    const caseRepo = createPgCaseRepository(appManaged.pool);
    const createdCase = await caseRepo.createCase({
      userId,
      title: 'STEP-013 Two-Pack Race Case',
      correlationId: 'corr-race-case',
    });

    const inputs: Record<string, unknown> = {
      marketplace: raceMarketplace,
      format: 'ebook',
      fileSizeMb: '2',
      listPrice: {
        value: { amountMinor: 499, currency: 'USD' },
        provenance: 'user_input',
      },
      fixedCosts: [
        {
          label: 'Editing',
          value: { amountMinor: 90000, currency: 'USD' },
          provenance: 'user_input',
        },
      ],
      scenarios: {
        low: { units: 100, listPriceMinor: 299, costVariancePercent: '0' },
        base: { units: 500, listPriceMinor: 499, costVariancePercent: '0' },
        high: { units: 1200, listPriceMinor: 999, costVariancePercent: '0' },
      },
    };

    const revRace = await caseRepo.saveRevision({
      userId,
      caseId: createdCase.id,
      inputs,
      inputsSchemaVersion: 1,
      inputsHash: hashCanonicalJson(inputs),
      correlationId: 'corr-race-rev',
    });
    expect(revRace).not.toBeNull();

    const rulePackRepo = createPgRulePackRepository(appManaged.pool);
    const getByIdSpy = vi.spyOn(rulePackRepo, 'getRulePackById');
    const calcRepo = createPgCalculationRepository(appManaged.pool);

    let resolveReadyToPin!: () => void;
    const readyToPin = new Promise<void>((resolve) => {
      resolveReadyToPin = resolve;
    });
    let releaseLoserTx!: () => void;
    const loserTxGate = new Promise<void>((resolve) => {
      releaseLoserTx = resolve;
    });

    let loserTxCalls = 0;
    const loserPromise = runCalculationUseCase(
      {
        caseRepo,
        rulePackRepo,
        calcRepo,
        runInTransaction: async (fn) => {
          loserTxCalls += 1;
          if (loserTxCalls === 1) {
            resolveReadyToPin();
            await loserTxGate;
          }
          return withTransaction(appManaged.pool, (client) =>
            fn(createPgCalculationRepository(client)),
          );
        },
      },
      {
        userId,
        caseId: createdCase.id,
        revisionNo: revRace!.revisionNo,
        validated: validateRunCalculationBody({
          sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
        }),
        correlationId: 'corr-race-loser-db',
      },
    );

    // Wait deterministically until Request A has selected pack1, computed with pack1, and reached transaction boundary
    await readyToPin;

    // Publish pack2 and run Request B to completion, pinning pack2
    const pub2 = await publishRulePackWithOperatorPool({
      connectionString: opUrl.toString(),
      artifact: pack2Artifact,
      correlationId: 'corr-race-pub-2',
    });
    const winnerDto = await runCalculationUseCase(
      {
        caseRepo,
        rulePackRepo,
        calcRepo,
        runInTransaction: (fn) =>
          withTransaction(appManaged.pool, (client) => fn(createPgCalculationRepository(client))),
      },
      {
        userId,
        caseId: createdCase.id,
        revisionNo: revRace!.revisionNo,
        validated: validateRunCalculationBody({
          sensitivityDrivers: [{ driver: 'units', perturbation: 200 }],
        }),
        correlationId: 'corr-race-winner-db',
      },
    );
    expect(winnerDto.ruleRef.id).toBe(pub2.record.id);

    // Release Request A: loses selection race, reloads pack2 by ID, recalculates, and persists winning run
    releaseLoserTx();
    const loserRetriedDto = await loserPromise;

    expect(loserTxCalls).toBe(2);
    expect(getByIdSpy).toHaveBeenCalledWith(pub2.record.id);
    expect(loserRetriedDto.ruleRef.id).toBe(pub2.record.id);
    expect(loserRetriedDto.ruleRef.version).toBe('2.0.0');
    expect(loserRetriedDto.runId).not.toBe(winnerDto.runId);

    // Verify only winning pinned selection is persisted
    const selectionRows = await adminPool.query<{ rule_pack_id: string }>(
      `SELECT rule_pack_id FROM public.revision_rule_pack_selections WHERE revision_id = $1`,
      [revRace!.id],
    );
    expect(selectionRows.rows).toHaveLength(1);
    expect(selectionRows.rows[0]?.rule_pack_id).toBe(pub2.record.id);

    // Verify all persisted runs reference the winning Rule Pack (none reference pack1)
    const runRows = await adminPool.query<{ id: string; rule_pack_id: string }>(
      `SELECT id, rule_pack_id FROM public.calculation_runs WHERE revision_id = $1`,
      [revRace!.id],
    );
    expect(runRows.rows).toHaveLength(2);
    expect(runRows.rows.every((r) => r.rule_pack_id === pub2.record.id)).toBe(true);
    expect(runRows.rows.some((r) => r.rule_pack_id === pub1.record.id)).toBe(false);

    // Verify exactly 1 calculation.run_completed audit event per newly created run
    const auditRows = await adminPool.query<{
      entity_id: string;
      details: Record<string, unknown>;
    }>(
      `SELECT entity_id, details
       FROM public.audit_log
       WHERE action = 'calculation.run_completed' AND details->>'revision_id' = $1`,
      [revRace!.id],
    );
    expect(auditRows.rows).toHaveLength(2);
    expect(new Set(auditRows.rows.map((r) => r.entity_id))).toEqual(
      new Set([winnerDto.runId, loserRetriedDto.runId]),
    );
    expect(auditRows.rows.every((r) => r.details.rule_pack_id === pub2.record.id)).toBe(true);

    // Verify no stale pack1 calculation result was returned or persisted
    const baseWinnerScenario = winnerDto.scenarios.base as {
      netContribution: { amountMinor: number };
    };
    const baseLoserRetriedScenario = loserRetriedDto.scenarios.base as {
      netContribution: { amountMinor: number };
    };
    expect(baseLoserRetriedScenario.netContribution.amountMinor).toBe(
      baseWinnerScenario.netContribution.amountMinor,
    );
  });
});
