import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  IdempotencyClaimLostError,
  createDatabasePool,
  createPgCalculationRepository,
  createPgCaseRepository,
  createPgIdempotencyRepository,
  createPgMemoRepository,
  createPgMemoRepositoryForTransaction,
  createPgUserRepository,
  runMigrations,
  withTransaction,
} from '../../packages/persistence/src/index';
import { parseRunId } from '../../packages/domain/src/index';
import { createIsolatedTestDb, MIGRATIONS_DIR } from './test-helper';

describe('STEP-021 — Memos & AI Invocations DB Integration Tests', () => {
  let testDbUrl: string;
  let dropTestDb: () => Promise<void>;
  let pool: Pool;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDb('step021_memos');
    testDbUrl = isolated.testDbUrl;
    dropTestDb = isolated.dropTestDb;
    pool = createDatabasePool({ connectionString: testDbUrl });
    await runMigrations(pool, { migrationsDir: MIGRATIONS_DIR });
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (dropTestDb) await dropTestDb();
  });

  it('inserts immutable memos, enforces ownership, and records content-free ai_invocations', async () => {
    const userRepo = createPgUserRepository(pool);
    const caseRepo = createPgCaseRepository(pool);
    const calcRepo = createPgCalculationRepository(pool);
    const memoRepo = createPgMemoRepository(pool);

    const owner = await userRepo.findOrCreateByIdpSubject({
      idpSubject: 'clerk|memo-owner',
      email: 'owner@example.com',
    });
    const otherUser = await userRepo.findOrCreateByIdpSubject({
      idpSubject: 'clerk|memo-other',
      email: 'other@example.com',
    });

    const createdCase = await caseRepo.createCase({
      userId: owner.user.id,
      title: 'Memo Test Case',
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
         'TEST_MEMO_PACK', '1.0.0', '2026-01-01', '{"royalty": 0.7}'::jsonb, $1,
         'https://example.com/rules', '2026-01-01', 'published', 'TEST_MARKET', 'ebook', 'USD'
       ) RETURNING id`,
      [`sha256:${'b'.repeat(64)}`],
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
    expect(calcRepo).toBeDefined();

    const memo = await memoRepo.insertMemo({
      runId,
      content: { summary: 'Test memo', disclaimerAcknowledged: true },
      promptVersion: '1.0.0',
      modelId: 'fake-deterministic-v1',
      validationStatus: 'passed',
    });

    expect(memo.runId).toBe(runId);
    expect(memo.validationStatus).toBe('passed');

    const owned = await memoRepo.getMemoByIdForUser({
      memoId: memo.id,
      userId: owner.user.id,
    });
    expect(owned?.memo.id).toBe(memo.id);
    expect(owned?.caseId).toBe(createdCase.id);

    const notOwned = await memoRepo.getMemoByIdForUser({
      memoId: memo.id,
      userId: otherUser.user.id,
    });
    expect(notOwned).toBeNull();

    const invocation = await memoRepo.recordAiInvocation({
      memoId: memo.id,
      userId: owner.user.id,
      modelId: 'fake-deterministic-v1',
      promptVersion: '1.0.0',
      inputTokens: 120,
      outputTokens: 80,
      costMicros: 0,
      latencyMs: 12,
      outcome: 'ok',
    });
    expect(invocation.outcome).toBe('ok');
    expect(invocation.memoId).toBe(memo.id);

    const count = await memoRepo.countUserAiInvocationsSince({
      userId: owner.user.id,
      since: new Date(Date.now() - 60_000),
    });
    expect(count).toBe(1);

    // Immutability check: UPDATE/DELETE on memos must fail
    await expect(
      pool.query(`UPDATE public.memos SET model_id = 'tampered' WHERE id = $1`, [memo.id]),
    ).rejects.toThrow(/immutable/i);
    await expect(pool.query(`DELETE FROM public.memos WHERE id = $1`, [memo.id])).rejects.toThrow(
      /purge/i,
    );
  });

  it('enforces daily AI invocation limit atomically across concurrent requests with distinct idempotency keys', async () => {
    const userRepo = createPgUserRepository(pool);
    const caseRepo = createPgCaseRepository(pool);
    const poolMemoRepo = createPgMemoRepository(pool);
    const poolIdemRepo = createPgIdempotencyRepository(pool);

    const concUser = await userRepo.findOrCreateByIdpSubject({
      idpSubject: 'clerk|memo-concurrent-budget',
      email: 'conc@example.com',
    });
    const createdCase = await caseRepo.createCase({
      userId: concUser.user.id,
      title: 'Concurrency Budget Case',
    });
    const savedRev = await caseRepo.saveRevision({
      caseId: createdCase.id,
      userId: concUser.user.id,
      inputsSchemaVersion: 1,
      inputs: { listPrice: { value: { amountMinor: 1499, currency: 'USD' } } },
      inputsHash: `sha256:${'e'.repeat(64)}`,
    });

    const rpRes = await pool.query<{ id: string }>(
      `INSERT INTO public.rule_packs (
         pack_key, version, effective_from, content, content_hash,
         source_ref, source_retrieved_at, status, marketplace, format, currency
       ) VALUES (
         'TEST_CONC_PACK', '1.0.0', '2026-01-01', '{"royalty": 0.7}'::jsonb, $1,
         'https://example.com/rules', '2026-01-01', 'published', 'TEST_MARKET', 'ebook', 'USD'
       ) RETURNING id`,
      [`sha256:${'f'.repeat(64)}`],
    );
    const runRes = await pool.query<{ id: string }>(
      `INSERT INTO public.calculation_runs (
         revision_id, rule_pack_id, engine_version, request_params_hash,
         scenario_params, results, trace, results_hash
       ) VALUES (
         $1, $2, '0.1.0', $3,
         '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, $4
       ) RETURNING id`,
      [savedRev.id, rpRes.rows[0]!.id, `sha256:${'1'.repeat(64)}`, `sha256:${'2'.repeat(64)}`],
    );
    const runId = parseRunId(runRes.rows[0]!.id);

    const endpoint = 'POST /api/v1/runs/[runId]/memos';
    const dailyCap = 3;
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const workers = Array.from({ length: 6 }, (_, idx) => async () => {
      const key = `conc-budget-key-${idx}`;
      const requestHash = `sha256:${String(idx).padStart(64, '0')}`;

      const phase1 = await withTransaction(pool, async (client) => {
        const txMemoRepo = createPgMemoRepositoryForTransaction(client);
        const txIdemRepo = createPgIdempotencyRepository(client);

        await txMemoRepo.acquireUserAiBudgetLock(concUser.user.id);
        const claim = await txIdemRepo.claim({
          userId: concUser.user.id,
          endpoint,
          key,
          requestHash,
        });
        expect(claim.status).toBe('claimed');

        const used = await txMemoRepo.countUserAiInvocationsAndInFlightSince({
          userId: concUser.user.id,
          since,
          endpoint,
          excludeIdempotencyKey: key,
        });
        if (used >= dailyCap) {
          await txIdemRepo.release({ userId: concUser.user.id, endpoint, key });
          await txMemoRepo.recordAiInvocation({
            userId: concUser.user.id,
            modelId: 'fake-deterministic-v1',
            promptVersion: '1.0.0',
            outcome: 'budget_blocked',
          });
          return 'blocked' as const;
        }
        return 'admitted' as const;
      });

      if (phase1 === 'blocked') {
        return 'blocked' as const;
      }

      // Simulate out-of-transaction LLM latency
      await new Promise((resolve) => setTimeout(resolve, 25));

      await withTransaction(pool, async (client) => {
        const txMemoRepo = createPgMemoRepositoryForTransaction(client);
        const txIdemRepo = createPgIdempotencyRepository(client);
        const saved = await txMemoRepo.insertMemo({
          runId,
          content: { summary: `Memo ${idx}`, disclaimerAcknowledged: true },
          promptVersion: '1.0.0',
          modelId: 'fake-deterministic-v1',
          validationStatus: 'passed',
        });
        await txMemoRepo.recordAiInvocation({
          memoId: saved.id,
          userId: concUser.user.id,
          modelId: 'fake-deterministic-v1',
          promptVersion: '1.0.0',
          inputTokens: 100,
          outputTokens: 50,
          costMicros: 0,
          latencyMs: 25,
          outcome: 'ok',
        });
        await txIdemRepo.complete({
          userId: concUser.user.id,
          endpoint,
          key,
          responseStatus: 201,
          responseBody: { id: saved.id },
        });
      });

      return 'admitted' as const;
    });

    const results = await Promise.all(workers.map((w) => w()));
    const admittedCount = results.filter((r) => r === 'admitted').length;
    const blockedCount = results.filter((r) => r === 'blocked').length;

    expect(admittedCount).toBe(dailyCap);
    expect(blockedCount).toBe(3);

    const memoCountRes = await pool.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM public.memos WHERE run_id = $1`,
      [runId],
    );
    expect(Number(memoCountRes.rows[0]?.total)).toBe(dailyCap);

    const invStatsRes = await pool.query<{ outcome: string; total: string }>(
      `SELECT outcome, count(*)::text AS total
       FROM public.ai_invocations
       WHERE user_id = $1
       GROUP BY outcome`,
      [concUser.user.id],
    );
    const byOutcome = new Map(invStatsRes.rows.map((r) => [r.outcome, Number(r.total)]));
    expect(byOutcome.get('ok')).toBe(dailyCap);
    expect(byOutcome.get('budget_blocked')).toBe(3);

    // Verify failure telemetry survives outside transaction while idempotency key is released
    await poolIdemRepo.claim({
      userId: concUser.user.id,
      endpoint,
      key: 'conc-fail-key',
      requestHash: `sha256:${'9'.repeat(64)}`,
    });
    await poolMemoRepo.recordAiInvocation({
      userId: concUser.user.id,
      modelId: 'fake-deterministic-v1',
      promptVersion: '1.0.0',
      outcome: 'error',
    });
    await poolIdemRepo.release({
      userId: concUser.user.id,
      endpoint,
      key: 'conc-fail-key',
    });

    const errRes = await pool.query<{ total: string }>(
      `SELECT count(*)::text AS total
       FROM public.ai_invocations
       WHERE user_id = $1 AND outcome = 'error'`,
      [concUser.user.id],
    );
    expect(Number(errRes.rows[0]?.total)).toBe(1);
  });

  it('recovers stale idempotency claims with bounded lease, concurrent serialization, stale-owner fencing, and budget expiry', async () => {
    const userRepo = createPgUserRepository(pool);
    const caseRepo = createPgCaseRepository(pool);
    const poolMemoRepo = createPgMemoRepository(pool);
    const poolIdemRepo = createPgIdempotencyRepository(pool);

    const leaseUser = await userRepo.findOrCreateByIdpSubject({
      idpSubject: 'clerk|memo-stale-lease',
      email: 'stale@example.com',
    });
    const createdCase = await caseRepo.createCase({
      userId: leaseUser.user.id,
      title: 'Stale Claim Recovery Case',
    });
    const savedRev = await caseRepo.saveRevision({
      caseId: createdCase.id,
      userId: leaseUser.user.id,
      inputsSchemaVersion: 1,
      inputs: { listPrice: { value: { amountMinor: 1499, currency: 'USD' } } },
      inputsHash: `sha256:${'3'.repeat(64)}`,
    });
    const rpRes = await pool.query<{ id: string }>(
      `INSERT INTO public.rule_packs (
         pack_key, version, effective_from, content, content_hash,
         source_ref, source_retrieved_at, status, marketplace, format, currency
       ) VALUES (
         'TEST_LEASE_PACK', '1.0.0', '2026-01-01', '{"royalty": 0.7}'::jsonb, $1,
         'https://example.com/rules', '2026-01-01', 'published', 'TEST_MARKET', 'ebook', 'USD'
       ) RETURNING id`,
      [`sha256:${'4'.repeat(64)}`],
    );
    const runRes = await pool.query<{ id: string }>(
      `INSERT INTO public.calculation_runs (
         revision_id, rule_pack_id, engine_version, request_params_hash,
         scenario_params, results, trace, results_hash
       ) VALUES (
         $1, $2, '0.1.0', $3,
         '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, $4
       ) RETURNING id`,
      [savedRev.id, rpRes.rows[0]!.id, `sha256:${'5'.repeat(64)}`, `sha256:${'6'.repeat(64)}`],
    );
    const runId = parseRunId(runRes.rows[0]!.id);

    const endpoint = 'POST /api/v1/runs/[runId]/memos';
    const key = 'stale-recovery-key-1';
    const requestHash = `sha256:${'7'.repeat(64)}`;
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    // 1. Fresh claim with 60s lease acquires generation 1 and counts toward active budget
    const firstClaim = await poolIdemRepo.claim({
      userId: leaseUser.user.id,
      endpoint,
      key,
      requestHash,
      leaseDurationMs: 60_000,
    });
    expect(firstClaim).toEqual({ status: 'claimed', claimGeneration: 1 });

    // 2. Fresh claim cannot be reclaimed prematurely
    const prematureReclaim = await poolIdemRepo.claim({
      userId: leaseUser.user.id,
      endpoint,
      key,
      requestHash,
      leaseDurationMs: 60_000,
    });
    expect(prematureReclaim).toEqual({ status: 'conflict', reason: 'in_progress' });

    // Active reservation counts toward daily budget for another key
    const activeBudgetCount = await poolMemoRepo.countUserAiInvocationsAndInFlightSince({
      userId: leaseUser.user.id,
      since,
      endpoint,
      excludeIdempotencyKey: 'other-key',
    });
    expect(activeBudgetCount).toBe(1);

    // 3. Simulate crash + lease expiry; expired reservation no longer counts toward active budget
    await pool.query(
      `UPDATE public.idempotency_keys
       SET lease_expires_at = now() - interval '1 second'
       WHERE user_id = $1 AND endpoint = $2 AND key = $3`,
      [leaseUser.user.id, endpoint, key],
    );

    const expiredBudgetCount = await poolMemoRepo.countUserAiInvocationsAndInFlightSince({
      userId: leaseUser.user.id,
      since,
      endpoint,
      excludeIdempotencyKey: 'other-key',
    });
    expect(expiredBudgetCount).toBe(0);

    // 4. Two concurrent recovery attempts serialize: exactly one acquires generation 2, the other gets in_progress
    const [racerA, racerB] = await Promise.all([
      withTransaction(pool, async (client) => {
        const txMemoRepo = createPgMemoRepositoryForTransaction(client);
        const txIdemRepo = createPgIdempotencyRepository(client);
        await txMemoRepo.acquireUserAiBudgetLock(leaseUser.user.id);
        return txIdemRepo.claim({
          userId: leaseUser.user.id,
          endpoint,
          key,
          requestHash,
          leaseDurationMs: 60_000,
        });
      }),
      withTransaction(pool, async (client) => {
        const txMemoRepo = createPgMemoRepositoryForTransaction(client);
        const txIdemRepo = createPgIdempotencyRepository(client);
        await txMemoRepo.acquireUserAiBudgetLock(leaseUser.user.id);
        return txIdemRepo.claim({
          userId: leaseUser.user.id,
          endpoint,
          key,
          requestHash,
          leaseDurationMs: 60_000,
        });
      }),
    ]);

    const winners = [racerA, racerB].filter((r) => r.status === 'claimed');
    const losers = [racerA, racerB].filter((r) => r.status === 'conflict');
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect(winners[0]).toEqual({ status: 'claimed', claimGeneration: 2 });
    expect(losers[0]).toEqual({ status: 'conflict', reason: 'in_progress' });

    // Reclaimed reservation once again counts toward active budget
    const reclaimedBudgetCount = await poolMemoRepo.countUserAiInvocationsAndInFlightSince({
      userId: leaseUser.user.id,
      since,
      endpoint,
      excludeIdempotencyKey: 'other-key',
    });
    expect(reclaimedBudgetCount).toBe(1);

    // 5. Stale owner (generation 1) cannot persist a memo, complete the idempotency record, or release generation 2
    await expect(
      withTransaction(pool, async (client) => {
        const txMemoRepo = createPgMemoRepositoryForTransaction(client);
        const txIdemRepo = createPgIdempotencyRepository(client);
        const staleMemo = await txMemoRepo.insertMemo({
          runId,
          content: { summary: 'Stale memo', disclaimerAcknowledged: true },
          promptVersion: '1.0.0',
          modelId: 'fake-deterministic-v1',
          validationStatus: 'passed',
        });
        await txMemoRepo.recordAiInvocation({
          memoId: staleMemo.id,
          userId: leaseUser.user.id,
          modelId: 'fake-deterministic-v1',
          promptVersion: '1.0.0',
          outcome: 'ok',
        });
        await txIdemRepo.complete({
          userId: leaseUser.user.id,
          endpoint,
          key,
          responseStatus: 201,
          responseBody: { id: staleMemo.id },
          claimGeneration: 1,
        });
      }),
    ).rejects.toThrow(IdempotencyClaimLostError);

    // Verify Phase 3 rollback: no memo or invocation persisted
    const staleMemoCheck = await pool.query<{ total: string }>(
      `SELECT count(*)::text AS total FROM public.memos WHERE run_id = $1`,
      [runId],
    );
    expect(Number(staleMemoCheck.rows[0]?.total)).toBe(0);

    // Stale release with generation 1 must NOT delete generation 2's claim
    await poolIdemRepo.release({
      userId: leaseUser.user.id,
      endpoint,
      key,
      claimGeneration: 1,
    });
    const stillClaimed = await pool.query<{
      claim_generation: string;
      response_status: number | null;
    }>(
      `SELECT claim_generation, response_status
       FROM public.idempotency_keys
       WHERE user_id = $1 AND endpoint = $2 AND key = $3`,
      [leaseUser.user.id, endpoint, key],
    );
    expect(stillClaimed.rows).toHaveLength(1);
    expect(Number(stillClaimed.rows[0]?.claim_generation)).toBe(2);
    expect(stillClaimed.rows[0]?.response_status).toBeNull();

    // 6. Phase 3 failure on generation 2 rolls back and remains recoverable via release + fresh claim
    await expect(
      withTransaction(pool, async (client) => {
        const txMemoRepo = createPgMemoRepositoryForTransaction(client);
        await txMemoRepo.insertMemo({
          runId,
          content: { summary: 'Transient Phase 3 failure', disclaimerAcknowledged: true },
          promptVersion: '1.0.0',
          modelId: 'fake-deterministic-v1',
          validationStatus: 'passed',
        });
        throw new Error('Simulated Phase 3 failure');
      }),
    ).rejects.toThrow('Simulated Phase 3 failure');

    await poolIdemRepo.release({
      userId: leaseUser.user.id,
      endpoint,
      key,
      claimGeneration: 2,
    });

    const recoveredClaim = await poolIdemRepo.claim({
      userId: leaseUser.user.id,
      endpoint,
      key,
      requestHash,
      leaseDurationMs: 60_000,
    });
    expect(recoveredClaim).toEqual({ status: 'claimed', claimGeneration: 1 });

    // 7. Owner completes Phase 3 cleanly; duplicate request replays and different payload conflicts
    const finalMemo = await withTransaction(pool, async (client) => {
      const txMemoRepo = createPgMemoRepositoryForTransaction(client);
      const txIdemRepo = createPgIdempotencyRepository(client);
      const saved = await txMemoRepo.insertMemo({
        runId,
        content: { summary: 'Final recovered memo', disclaimerAcknowledged: true },
        promptVersion: '1.0.0',
        modelId: 'fake-deterministic-v1',
        validationStatus: 'passed',
      });
      await txIdemRepo.complete({
        userId: leaseUser.user.id,
        endpoint,
        key,
        responseStatus: 201,
        responseBody: { id: saved.id },
        claimGeneration: 1,
      });
      return saved;
    });

    const replay = await poolIdemRepo.claim({
      userId: leaseUser.user.id,
      endpoint,
      key,
      requestHash,
      leaseDurationMs: 60_000,
    });
    expect(replay).toEqual({
      status: 'replay',
      responseStatus: 201,
      responseBody: { id: finalMemo.id },
    });

    const mismatch = await poolIdemRepo.claim({
      userId: leaseUser.user.id,
      endpoint,
      key,
      requestHash: `sha256:${'8'.repeat(64)}`,
      leaseDurationMs: 60_000,
    });
    expect(mismatch).toEqual({ status: 'conflict', reason: 'payload_mismatch' });
  });
});
