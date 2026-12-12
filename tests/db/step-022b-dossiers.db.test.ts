import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createDatabasePool,
  createPgCaseRepository,
  createPgDossierRepository,
  createPgMemoRepository,
  createPgUserRepository,
  purgePendingBusinessCase,
  runMigrations,
} from '../../packages/persistence/src/index';
import { parseDossierId, parseRunId } from '../../packages/domain/src/index';
import { createIsolatedTestDb, MIGRATIONS_DIR } from './test-helper';

describe('STEP-022B — Dossiers Migration 005 & PgDossierRepository DB Tests', () => {
  let testDbUrl: string;
  let dropTestDb: () => Promise<void>;
  let pool: Pool;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDb('step022b_dossiers');
    testDbUrl = isolated.testDbUrl;
    dropTestDb = isolated.dropTestDb;
    pool = createDatabasePool({ connectionString: testDbUrl });
    await runMigrations(pool, { migrationsDir: MIGRATIONS_DIR });
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (dropTestDb) await dropTestDb();
  });

  async function seedRunForOwner(suffix: string) {
    const userRepo = createPgUserRepository(pool);
    const caseRepo = createPgCaseRepository(pool);

    const owner = await userRepo.findOrCreateByIdpSubject({
      idpSubject: `clerk|dossier-owner-${suffix}`,
      email: `owner-${suffix}@example.com`,
    });
    const otherUser = await userRepo.findOrCreateByIdpSubject({
      idpSubject: `clerk|dossier-other-${suffix}`,
      email: `other-${suffix}@example.com`,
    });

    const createdCase = await caseRepo.createCase({
      userId: owner.user.id,
      title: `Dossier Test Case ${suffix}`,
    });
    const savedRev = await caseRepo.saveRevision({
      caseId: createdCase.id,
      userId: owner.user.id,
      inputsSchemaVersion: 1,
      inputs: { listPrice: { value: { amountMinor: 1499, currency: 'USD' } } },
      inputsHash: `sha256:${'a'.repeat(64)}`,
    });

    const rpRes = await pool.query<{ id: string }>(
      `INSERT INTO public.rule_packs (
         pack_key, version, effective_from, content, content_hash,
         source_ref, source_retrieved_at, status, marketplace, format, currency
       ) VALUES (
         $1, '1.0.0', '2026-01-01', '{"royalty": 0.7}'::jsonb, $2,
         'https://example.com/rules', '2026-01-01', 'published', 'TEST_MARKET', 'ebook', 'USD'
       ) RETURNING id`,
      [`TEST_DOSSIER_PACK_${suffix}`, `sha256:${'b'.repeat(64)}`],
    );
    const rulePackId = rpRes.rows[0]!.id;

    const runRes = await pool.query<{ id: string }>(
      `INSERT INTO public.calculation_runs (
         revision_id, rule_pack_id, engine_version, request_params_hash,
         scenario_params, results, trace, results_hash
       ) VALUES (
         $1, $2, '0.1.0', $3,
         '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, $4
       ) RETURNING id`,
      [savedRev.id, rulePackId, `sha256:${'c'.repeat(64)}`, `sha256:${'d'.repeat(64)}`],
    );
    const runId = parseRunId(runRes.rows[0]!.id);

    return { owner: owner.user, otherUser: otherUser.user, createdCase, savedRev, runId };
  }

  it('creates immutable versioned dossiers, enforces constraints, and respects ownership & pending_deletion', async () => {
    const { owner, otherUser, createdCase, savedRev, runId } = await seedRunForOwner('basic');
    const dossierRepo = createPgDossierRepository(pool);
    const caseRepo = createPgCaseRepository(pool);
    const memoRepo = createPgMemoRepository(pool);

    const hashV1 = `sha256:${'1'.repeat(64)}`;
    const hashV2 = `sha256:${'2'.repeat(64)}`;

    const v1 = await dossierRepo.createDossierSnapshot({
      runId,
      memoId: null,
      format: 'markdown',
      contentHash: hashV1,
      storageKey: null,
    });
    expect(v1.version).toBe(1);
    expect(v1.format).toBe('markdown');
    expect(v1.memoId).toBeNull();
    expect(v1.storageKey).toBeNull();
    expect(v1.contentHash).toBe(hashV1);

    const memo = await memoRepo.insertMemo({
      runId,
      content: { summary: 'Test memo' },
      promptVersion: '1.0.0',
      modelId: 'fake-deterministic-v1',
      validationStatus: 'passed',
    });

    const v2 = await dossierRepo.createDossierSnapshot({
      runId,
      memoId: memo.id,
      format: 'markdown',
      contentHash: hashV2,
      storageKey: null,
    });
    expect(v2.version).toBe(2);
    expect(v2.memoId).toBe(memo.id);

    // Owner lookups
    const byId = await dossierRepo.getDossierByIdForUser({ dossierId: v1.id, userId: owner.id });
    expect(byId?.dossier.id).toBe(v1.id);
    expect(byId?.caseId).toBe(createdCase.id);
    expect(byId?.revisionId).toBe(savedRev.id);

    const listed = await dossierRepo.listDossiersForRunForUser({
      runId,
      userId: owner.id,
      format: 'markdown',
    });
    expect(listed.map((d) => d.version)).toEqual([2, 1]);

    const latest = await dossierRepo.getLatestDossierForRunForUser({
      runId,
      userId: owner.id,
      format: 'markdown',
    });
    expect(latest?.id).toBe(v2.id);

    // Non-owner isolation
    expect(
      await dossierRepo.getDossierByIdForUser({ dossierId: v1.id, userId: otherUser.id }),
    ).toBeNull();
    expect(await dossierRepo.listDossiersForRunForUser({ runId, userId: otherUser.id })).toEqual(
      [],
    );
    expect(
      await dossierRepo.getLatestDossierForRunForUser({ runId, userId: otherUser.id }),
    ).toBeNull();
    expect(
      await dossierRepo.createOrReuseDossierSnapshotForUser({
        runId,
        userId: otherUser.id,
        format: 'markdown',
        contentHash: hashV2,
      }),
    ).toBeNull();

    // Missing dossier ID
    expect(
      await dossierRepo.getDossierByIdForUser({
        dossierId: parseDossierId('00000000-0000-4000-8000-000000000000'),
        userId: owner.id,
      }),
    ).toBeNull();

    // Immutability: UPDATE/DELETE rejected even by default role and nimphy_app
    await expect(
      pool.query(`UPDATE public.dossiers SET content_hash = 'tampered' WHERE id = $1`, [v1.id]),
    ).rejects.toThrow(/immutable/i);
    await expect(pool.query(`DELETE FROM public.dossiers WHERE id = $1`, [v1.id])).rejects.toThrow(
      /purge/i,
    );

    const appClient = await pool.connect();
    try {
      await appClient.query('SET ROLE nimphy_app;');
      await expect(
        appClient.query(`UPDATE public.dossiers SET content_hash = 'tampered' WHERE id = $1`, [
          v1.id,
        ]),
      ).rejects.toThrow();
      await expect(
        appClient.query(`DELETE FROM public.dossiers WHERE id = $1`, [v1.id]),
      ).rejects.toThrow();
    } finally {
      await appClient.query('RESET ROLE;');
      appClient.release();
    }

    // Check constraints: invalid version, invalid format, duplicate (run_id, format, version)
    await expect(
      pool.query(
        `INSERT INTO public.dossiers (run_id, version, format, content_hash) VALUES ($1, 0, 'markdown', $2)`,
        [runId, hashV1],
      ),
    ).rejects.toThrow(/check/i);
    await expect(
      pool.query(
        `INSERT INTO public.dossiers (run_id, version, format, content_hash) VALUES ($1, 1, 'html', $2)`,
        [runId, hashV1],
      ),
    ).rejects.toThrow(/check/i);
    await expect(
      pool.query(
        `INSERT INTO public.dossiers (run_id, version, format, content_hash) VALUES ($1, 1, 'markdown', $2)`,
        [runId, hashV1],
      ),
    ).rejects.toThrow(/unique/i);

    // Pending deletion hides dossiers from owner
    await caseRepo.requestCaseDeletion({ caseId: createdCase.id, userId: owner.id });
    expect(
      await dossierRepo.getDossierByIdForUser({ dossierId: v1.id, userId: owner.id }),
    ).toBeNull();
    expect(await dossierRepo.listDossiersForRunForUser({ runId, userId: owner.id })).toEqual([]);
    expect(await dossierRepo.getLatestDossierForRunForUser({ runId, userId: owner.id })).toBeNull();
    expect(
      await dossierRepo.createOrReuseDossierSnapshotForUser({
        runId,
        userId: owner.id,
        format: 'markdown',
        contentHash: hashV2,
      }),
    ).toBeNull();

    // Authorized purge cascades to dossiers
    const purgeClient = await pool.connect();
    try {
      await purgeClient.query('SET ROLE nimphy_purge;');
      const purgeResult = await purgePendingBusinessCase(purgeClient, createdCase.id);
      expect(purgeResult.purged).toBe(true);
    } finally {
      await purgeClient.query('RESET ROLE;');
      purgeClient.release();
    }

    const remaining = await pool.query(
      `SELECT count(*)::int AS cnt FROM public.dossiers WHERE run_id = $1`,
      [runId],
    );
    expect(remaining.rows[0]?.cnt).toBe(0);
  });

  it('allocates sequential versions safely under concurrency and deduplicates identical content hashes', async () => {
    const { owner, runId } = await seedRunForOwner('concurrent');
    const dossierRepo = createPgDossierRepository(pool);

    const hashA = `sha256:${'a'.repeat(64)}`;
    const hashB = `sha256:${'b'.repeat(64)}`;

    // 1. Concurrent createOrReuse with identical hash creates exactly 1 version
    const reuseResults = await Promise.all(
      Array.from({ length: 6 }, () =>
        dossierRepo.createOrReuseDossierSnapshotForUser({
          runId,
          userId: owner.id,
          memoId: null,
          format: 'markdown',
          contentHash: hashA,
          storageKey: null,
        }),
      ),
    );
    const nonNullReuse = reuseResults.filter((r): r is NonNullable<typeof r> => r !== null);
    expect(nonNullReuse).toHaveLength(6);
    expect(nonNullReuse.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(nonNullReuse.map((r) => r.dossier.id)).size).toBe(1);
    expect(nonNullReuse[0]!.dossier.version).toBe(1);

    // 2. Different content hash creates version 2 without overwriting version 1
    const v2Result = await dossierRepo.createOrReuseDossierSnapshotForUser({
      runId,
      userId: owner.id,
      memoId: null,
      format: 'markdown',
      contentHash: hashB,
      storageKey: null,
    });
    expect(v2Result?.created).toBe(true);
    expect(v2Result?.dossier.version).toBe(2);

    // 3. Concurrent explicit createDossierSnapshot calls produce distinct sequential versions 3..7
    const explicitResults = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        dossierRepo.createDossierSnapshot({
          runId,
          memoId: null,
          format: 'markdown',
          contentHash: `sha256:${String(idx + 3).repeat(64)}`,
          storageKey: null,
        }),
      ),
    );
    const versions = explicitResults.map((d) => d.version).sort((a, b) => a - b);
    expect(versions).toEqual([3, 4, 5, 6, 7]);
  });
});
