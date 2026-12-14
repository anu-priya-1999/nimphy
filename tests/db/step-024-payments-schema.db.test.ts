import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parsePaymentEventId } from '../../packages/domain/src/index';
import {
  claimPaymentEventForProcessing,
  createDatabasePool,
  createPgCaseRepository,
  createPgUserRepository,
  fetchDuePaymentEventIds,
  purgePendingBusinessCase,
  runMigrations,
  withTransaction,
} from '../../packages/persistence/src/index';
import { createIsolatedTestDb, MIGRATIONS_DIR } from './test-helper';

describe('STEP-024 — Payments Schema (Migration 007), Claim/Lease, Lock Order & Case Deletion Guards DB Tests', () => {
  let testDbUrl: string;
  let dropTestDb: () => Promise<void>;
  let pool: ReturnType<typeof createDatabasePool>;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDb('step024_payments');
    testDbUrl = isolated.testDbUrl;
    dropTestDb = isolated.dropTestDb;
    pool = createDatabasePool({ connectionString: testDbUrl });
    await runMigrations(pool, { migrationsDir: MIGRATIONS_DIR });
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (dropTestDb) await dropTestDb();
  });

  async function seedUserCaseAndPricePoint(suffix: string) {
    const userRepo = createPgUserRepository(pool);
    const caseRepo = createPgCaseRepository(pool);

    const user = await userRepo.findOrCreateByIdpSubject({
      idpSubject: `clerk|step024-user-${suffix}`,
      email: `step024-${suffix}@example.com`,
    });

    const createdCase = await caseRepo.createCase({
      userId: user.user.id,
      title: `Step 024 Case ${suffix}`,
      correlationId: `corr-${suffix}`,
    });

    const ppRes = await pool.query<{ id: string }>(
      `INSERT INTO price_points (code, amount_minor, currency, active)
       VALUES ($1, 5900, 'USD', true)
       RETURNING id`,
      [`pp_${suffix}`],
    );

    return {
      userId: user.user.id,
      caseId: createdCase.id,
      pricePointId: ppRes.rows[0]!.id,
      caseRepo,
    };
  }

  it('enforces one open order per case and one entitlement per order', async () => {
    const { userId, caseId, pricePointId } = await seedUserCaseAndPricePoint('unique_idx');

    const firstOrder = await pool.query<{ id: string }>(
      `INSERT INTO orders (user_id, case_id, price_point_id, amount_minor, currency, status)
       VALUES ($1, $2, $3, 5900, 'USD', 'CREATED')
       RETURNING id`,
      [userId, caseId, pricePointId],
    );

    // Second open order for the same case must be rejected by orders_one_open_per_case
    await expect(
      pool.query(
        `INSERT INTO orders (user_id, case_id, price_point_id, amount_minor, currency, status)
         VALUES ($1, $2, $3, 5900, 'USD', 'APPROVAL_PENDING')`,
        [userId, caseId, pricePointId],
      ),
    ).rejects.toMatchObject({ code: '23505' });

    // Once the first order is COMPLETED, a second order is allowed and can have its own entitlement,
    // while duplicate entitlement for the same order_id is rejected.
    await pool.query(`UPDATE orders SET status = 'COMPLETED' WHERE id = $1`, [
      firstOrder.rows[0]!.id,
    ]);

    await pool.query(
      `INSERT INTO entitlements (user_id, case_id, order_id, scope, status)
       VALUES ($1, $2, $3, 'dossier_export', 'active')`,
      [userId, caseId, firstOrder.rows[0]!.id],
    );

    await expect(
      pool.query(
        `INSERT INTO entitlements (user_id, case_id, order_id, scope, status)
         VALUES ($1, $2, $3, 'dossier_export', 'active')`,
        [userId, caseId, firstOrder.rows[0]!.id],
      ),
    ).rejects.toMatchObject({ code: '23505' });

    // Revoking an entitlement requires both revoked_at and revoke_reason
    await expect(
      pool.query(
        `UPDATE entitlements SET status = 'revoked', revoked_at = now() WHERE order_id = $1`,
        [firstOrder.rows[0]!.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('blocks purging a case with an active entitlement via CHECK constraint and preserves financial rows on SET NULL after revocation', async () => {
    const { userId, caseId, pricePointId, caseRepo } =
      await seedUserCaseAndPricePoint('purge_check');

    const orderRes = await pool.query<{ id: string }>(
      `INSERT INTO orders (user_id, case_id, price_point_id, amount_minor, currency, status)
       VALUES ($1, $2, $3, 5900, 'USD', 'COMPLETED')
       RETURNING id`,
      [userId, caseId, pricePointId],
    );
    const orderId = orderRes.rows[0]!.id;

    await pool.query(
      `INSERT INTO entitlements (user_id, case_id, order_id, scope, status)
       VALUES ($1, $2, $3, 'dossier_export', 'active')`,
      [userId, caseId, orderId],
    );

    // Simulate a case somehow marked pending_deletion while entitlement is still active:
    // the DB CHECK (status = 'revoked' OR case_id IS NOT NULL) must block purge's ON DELETE SET NULL.
    await pool.query(
      `UPDATE business_cases SET status = 'pending_deletion', deletion_requested_at = now() WHERE id = $1`,
      [caseId],
    );
    await expect(purgePendingBusinessCase(pool, caseId)).rejects.toMatchObject({ code: '23514' });

    // Restore to active and test the real phase-1 deletion guard flow:
    await pool.query(
      `UPDATE business_cases SET status = 'active', deletion_requested_at = NULL WHERE id = $1`,
      [caseId],
    );

    // Unacknowledged paid loss -> ERR-LIFE-002 condition
    const unacked = await caseRepo.requestCaseDeletion({
      userId,
      caseId,
      acknowledgePaidLoss: false,
      correlationId: 'corr-unacked',
    });
    expect(unacked).toEqual({ status: 'paid_loss_unacknowledged' });

    // Also add an unpaid open order to verify it gets expired atomically in phase 1
    const unpaidOrderRes = await pool.query<{ id: string }>(
      `INSERT INTO orders (user_id, case_id, price_point_id, amount_minor, currency, status)
       VALUES ($1, $2, $3, 5900, 'USD', 'APPROVAL_PENDING')
       RETURNING id`,
      [userId, caseId, pricePointId],
    );

    const acked = await caseRepo.requestCaseDeletion({
      userId,
      caseId,
      acknowledgePaidLoss: true,
      correlationId: 'corr-acked',
    });
    expect(acked).toEqual({
      status: 'deletion_requested',
      revokedEntitlementCount: 1,
      expiredOrderCount: 1,
    });

    // Verify entitlement revoked with 'case_deleted' and unpaid order EXPIRED
    const entCheck = await pool.query<{ status: string; revoke_reason: string }>(
      `SELECT status, revoke_reason FROM entitlements WHERE order_id = $1`,
      [orderId],
    );
    expect(entCheck.rows[0]).toEqual({ status: 'revoked', revoke_reason: 'case_deleted' });

    const unpaidCheck = await pool.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [unpaidOrderRes.rows[0]!.id],
    );
    expect(unpaidCheck.rows[0]?.status).toBe('EXPIRED');

    // Now purge succeeds and sets case_id = NULL on orders and entitlements while retaining rows
    await purgePendingBusinessCase(pool, caseId);

    const retainedOrder = await pool.query<{ case_id: string | null; user_id: string }>(
      `SELECT case_id, user_id FROM orders WHERE id = $1`,
      [orderId],
    );
    expect(retainedOrder.rows[0]).toEqual({ case_id: null, user_id: userId });

    const retainedEnt = await pool.query<{ case_id: string | null; status: string }>(
      `SELECT case_id, status FROM entitlements WHERE order_id = $1`,
      [orderId],
    );
    expect(retainedEnt.rows[0]).toEqual({ case_id: null, status: 'revoked' });

    // ON DELETE RESTRICT prevents removing app_users while orders/entitlements exist
    // (PostgreSQL 16 reports SQLSTATE 23503 and PostgreSQL 18 reports 23001 for RESTRICT)
    await pool.query(
      `UPDATE app_users SET status = 'pending_deletion', deletion_requested_at = now() WHERE id = $1`,
      [userId],
    );
    await expect(pool.query(`SELECT nimphy_purge_app_user($1)`, [userId])).rejects.toMatchObject({
      code: expect.stringMatching(/^(23001|23503)$/),
      constraint: 'orders_user_id_fkey',
    });
  });

  it('blocks case deletion with payment_in_flight when an order is CAPTURE_REQUESTED', async () => {
    const { userId, caseId, pricePointId, caseRepo } =
      await seedUserCaseAndPricePoint('capture_inflight');

    await pool.query(
      `INSERT INTO orders (user_id, case_id, price_point_id, amount_minor, currency, status, capture_requested_at)
       VALUES ($1, $2, $3, 5900, 'USD', 'CAPTURE_REQUESTED', now())`,
      [userId, caseId, pricePointId],
    );

    const result = await caseRepo.requestCaseDeletion({
      userId,
      caseId,
      acknowledgePaidLoss: true,
      correlationId: 'corr-inflight',
    });
    expect(result).toEqual({ status: 'payment_in_flight' });
  });

  it('enforces payment_events immutability and concurrent claim/lease semantics', async () => {
    const evtRes = await pool.query<{ id: string }>(
      `INSERT INTO payment_events (paypal_event_id, event_type, summary, raw_body, processing_status, next_retry_at)
       VALUES ('WH-EVT-1', 'PAYMENT.CAPTURE.COMPLETED', '{"amount":"59.00"}'::jsonb, '{"payer":"secret"}'::jsonb, 'RECEIVED', now() - interval '5 seconds')
       RETURNING id`,
    );
    const eventId = parsePaymentEventId(evtRes.rows[0]!.id);

    // Immutability: cannot delete or modify summary/paypal_event_id
    await expect(
      pool.query(`DELETE FROM payment_events WHERE id = $1`, [eventId]),
    ).rejects.toMatchObject({
      code: '42501',
    });
    await expect(
      pool.query(`UPDATE payment_events SET summary = '{}'::jsonb WHERE id = $1`, [eventId]),
    ).rejects.toMatchObject({ code: '42501' });

    // Normal processing-field updates continue to work while raw_body is intact
    await pool.query(`UPDATE payment_events SET outcome_reason = 'PENDING_CAPTURE' WHERE id = $1`, [
      eventId,
    ]);

    // Existing raw_body cannot be replaced with different non-null content
    await expect(
      pool.query(
        `UPDATE payment_events SET raw_body = '{"payer":"tampered"}'::jsonb WHERE id = $1`,
        [eventId],
      ),
    ).rejects.toMatchObject({ code: '42501' });

    // Redacting raw_body to NULL without setting raw_body_redacted_at is rejected
    await expect(
      pool.query(`UPDATE payment_events SET raw_body = NULL WHERE id = $1`, [eventId]),
    ).rejects.toMatchObject({ code: '42501' });

    // Concurrent claim: two workers race; exactly one wins
    const [c1, c2] = await Promise.all([
      claimPaymentEventForProcessing(pool, {
        eventId,
        nextRetryDelaySeconds: 60,
        maxAttempts: 8,
      }),
      claimPaymentEventForProcessing(pool, {
        eventId,
        nextRetryDelaySeconds: 60,
        maxAttempts: 8,
      }),
    ]);

    const winners = [c1, c2].filter((c) => c.claimed);
    const losers = [c1, c2].filter((c) => !c.claimed);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect(winners[0]).toMatchObject({
      claimed: true,
      attemptCount: 1,
      processingStatus: 'RECEIVED',
    });

    // Exhausting maxAttempts transitions to FAILED_TERMINAL
    await pool.query(
      `UPDATE payment_events
       SET attempt_count = 8, processing_status = 'FAILED_RETRYABLE', next_retry_at = now() - interval '1 second'
       WHERE id = $1`,
      [eventId],
    );
    const terminalClaim = await claimPaymentEventForProcessing(pool, {
      eventId,
      nextRetryDelaySeconds: 60,
      maxAttempts: 8,
    });
    expect(terminalClaim).toEqual({
      claimed: true,
      eventId,
      attemptCount: 9,
      processingStatus: 'FAILED_TERMINAL',
    });

    // SKIP LOCKED sweeper query returns disjoint due events across concurrent transactions
    const due1Res = await pool.query<{ id: string }>(
      `INSERT INTO payment_events (paypal_event_id, event_type, summary, processing_status, next_retry_at)
       VALUES ('WH-EVT-DUE-1', 'PAYMENT.CAPTURE.COMPLETED', '{}'::jsonb, 'RECEIVED', now() - interval '10 seconds')
       RETURNING id`,
    );
    const due2Res = await pool.query<{ id: string }>(
      `INSERT INTO payment_events (paypal_event_id, event_type, summary, processing_status, next_retry_at)
       VALUES ('WH-EVT-DUE-2', 'PAYMENT.CAPTURE.COMPLETED', '{}'::jsonb, 'FAILED_RETRYABLE', now() - interval '5 seconds')
       RETURNING id`,
    );

    const tx1 = withTransaction(pool, async (client) => {
      const ids = await fetchDuePaymentEventIds(client, 1);
      await new Promise((resolve) => setTimeout(resolve, 60));
      return ids;
    });
    const tx2 = withTransaction(pool, async (client) => {
      await new Promise((resolve) => setTimeout(resolve, 15));
      return fetchDuePaymentEventIds(client, 1);
    });

    const [ids1, ids2] = await Promise.all([tx1, tx2]);
    expect(ids1).toHaveLength(1);
    expect(ids2).toHaveLength(1);
    expect(ids1[0]).not.toBe(ids2[0]);
    expect(new Set([ids1[0], ids2[0]])).toEqual(
      new Set([parsePaymentEventId(due1Res.rows[0]!.id), parsePaymentEventId(due2Res.rows[0]!.id)]),
    );
  });

  it('enforces one-way raw_body redaction lifecycle on payment_events', async () => {
    // 1. Permitted redaction: raw_body -> NULL with raw_body_redacted_at set
    const withBodyRes = await pool.query<{ id: string }>(
      `INSERT INTO payment_events (paypal_event_id, event_type, summary, raw_body, processing_status, processed_at)
       VALUES ('WH-EVT-REDACT-1', 'PAYMENT.CAPTURE.COMPLETED', '{"amount":"59.00"}'::jsonb, '{"payer":"alice@example.com"}'::jsonb, 'PROCESSED', now())
       RETURNING id`,
    );
    const withBodyId = withBodyRes.rows[0]!.id;

    // Replacing existing raw_body with different non-null content is rejected
    await expect(
      pool.query(
        `UPDATE payment_events SET raw_body = '{"payer":"bob@example.com"}'::jsonb WHERE id = $1`,
        [withBodyId],
      ),
    ).rejects.toMatchObject({ code: '42501' });

    // Setting raw_body_redacted_at while keeping raw_body unchanged is rejected with 42501
    await expect(
      pool.query(`UPDATE payment_events SET raw_body_redacted_at = now() WHERE id = $1`, [
        withBodyId,
      ]),
    ).rejects.toMatchObject({ code: '42501' });

    // Permitted redaction (account-deletion redaction workflow) succeeds
    await pool.query(
      `UPDATE payment_events
       SET raw_body = NULL, raw_body_redacted_at = now()
       WHERE id = $1 AND raw_body IS NOT NULL`,
      [withBodyId],
    );

    const redactedRow = await pool.query<{
      raw_body: unknown;
      raw_body_redacted_at: Date | null;
    }>(`SELECT raw_body, raw_body_redacted_at FROM payment_events WHERE id = $1`, [withBodyId]);
    expect(redactedRow.rows[0]?.raw_body).toBeNull();
    expect(redactedRow.rows[0]?.raw_body_redacted_at).toBeInstanceOf(Date);

    // Attempted restoration of redacted raw_body is rejected
    await expect(
      pool.query(
        `UPDATE payment_events SET raw_body = '{"payer":"alice@example.com"}'::jsonb WHERE id = $1`,
        [withBodyId],
      ),
    ).rejects.toMatchObject({ code: '42501' });

    // Attempted clearing or modification of raw_body_redacted_at is rejected
    await expect(
      pool.query(`UPDATE payment_events SET raw_body_redacted_at = NULL WHERE id = $1`, [
        withBodyId,
      ]),
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      pool.query(
        `UPDATE payment_events SET raw_body_redacted_at = now() + interval '1 day' WHERE id = $1`,
        [withBodyId],
      ),
    ).rejects.toMatchObject({ code: '42501' });

    // Normal permitted processing-field updates continue to work after redaction
    await pool.query(`UPDATE payment_events SET outcome_reason = 'ALREADY_APPLIED' WHERE id = $1`, [
      withBodyId,
    ]);
    const updatedRow = await pool.query<{ outcome_reason: string | null }>(
      `SELECT outcome_reason FROM payment_events WHERE id = $1`,
      [withBodyId],
    );
    expect(updatedRow.rows[0]?.outcome_reason).toBe('ALREADY_APPLIED');

    // 2. Event inserted with NULL raw_body cannot be populated later or have raw_body_redacted_at set arbitrarily
    const noBodyRes = await pool.query<{ id: string }>(
      `INSERT INTO payment_events (paypal_event_id, event_type, summary, raw_body, processing_status)
       VALUES ('WH-EVT-REDACT-2', 'PAYMENT.CAPTURE.COMPLETED', '{"amount":"59.00"}'::jsonb, NULL, 'RECEIVED')
       RETURNING id`,
    );
    const noBodyId = noBodyRes.rows[0]!.id;

    await expect(
      pool.query(`UPDATE payment_events SET raw_body = '{"injected":true}'::jsonb WHERE id = $1`, [
        noBodyId,
      ]),
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      pool.query(`UPDATE payment_events SET raw_body_redacted_at = now() WHERE id = $1`, [
        noBodyId,
      ]),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('serializes concurrent case deletion and order settlement following global lock order without deadlock', async () => {
    const { userId, caseId, pricePointId, caseRepo } =
      await seedUserCaseAndPricePoint('lock_order');

    const orderRes = await pool.query<{ id: string }>(
      `INSERT INTO orders (user_id, case_id, price_point_id, amount_minor, currency, status)
       VALUES ($1, $2, $3, 5900, 'USD', 'CAPTURE_REQUESTED')
       RETURNING id`,
      [userId, caseId, pricePointId],
    );
    const orderId = orderRes.rows[0]!.id;

    // Transaction A follows global lock order: business_cases (FOR SHARE) -> orders (FOR UPDATE) -> settle COMPLETED + entitlement
    const settleTx = withTransaction(pool, async (client) => {
      await client.query(`SELECT id FROM business_cases WHERE id = $1 FOR SHARE`, [caseId]);
      const ord = await client.query<{ status: string; case_id: string | null }>(
        `SELECT status, case_id FROM orders WHERE id = $1 FOR UPDATE`,
        [orderId],
      );
      if (ord.rows[0]?.case_id && ord.rows[0]?.status === 'CAPTURE_REQUESTED') {
        await client.query(
          `UPDATE orders SET status = 'COMPLETED', updated_at = now() WHERE id = $1`,
          [orderId],
        );
        await client.query(
          `INSERT INTO entitlements (user_id, case_id, order_id, scope, status)
           VALUES ($1, $2, $3, 'dossier_export', 'active')
           ON CONFLICT (order_id) DO NOTHING`,
          [userId, caseId, orderId],
        );
      }
      return 'settled';
    });

    // Transaction B runs requestCaseDeletion concurrently (business_cases FOR UPDATE -> orders FOR UPDATE)
    const deleteTx = caseRepo.requestCaseDeletion({
      userId,
      caseId,
      acknowledgePaidLoss: false,
      correlationId: 'corr-lock-race',
    });

    const [settleResult, deleteResult] = await Promise.all([settleTx, deleteTx]);
    expect(settleResult).toBe('settled');
    // Regardless of which won first, deletion is refused cleanly (either payment_in_flight or paid_loss_unacknowledged)
    expect(['payment_in_flight', 'paid_loss_unacknowledged']).toContain(deleteResult.status);
  });

  it('rolls back phase-1 entitlement revocation and order expiry if business_cases update fails', async () => {
    const { userId, caseId, pricePointId, caseRepo } =
      await seedUserCaseAndPricePoint('phase1_rollback');

    const completedOrderRes = await pool.query<{ id: string }>(
      `INSERT INTO orders (user_id, case_id, price_point_id, amount_minor, currency, status)
       VALUES ($1, $2, $3, 5900, 'USD', 'COMPLETED')
       RETURNING id`,
      [userId, caseId, pricePointId],
    );
    const completedOrderId = completedOrderRes.rows[0]!.id;

    await pool.query(
      `INSERT INTO entitlements (user_id, case_id, order_id, scope, status)
       VALUES ($1, $2, $3, 'dossier_export', 'active')`,
      [userId, caseId, completedOrderId],
    );

    const openOrderRes = await pool.query<{ id: string }>(
      `INSERT INTO orders (user_id, case_id, price_point_id, amount_minor, currency, status)
       VALUES ($1, $2, $3, 5900, 'USD', 'APPROVED')
       RETURNING id`,
      [userId, caseId, pricePointId],
    );
    const openOrderId = openOrderRes.rows[0]!.id;

    await pool.query(`
      CREATE OR REPLACE FUNCTION test_fail_case_pending_deletion()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.status = 'pending_deletion' THEN
          RAISE EXCEPTION 'simulated phase-1 failure' USING ERRCODE = 'P0001';
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER trg_test_fail_case_pending_deletion
        BEFORE UPDATE ON business_cases
        FOR EACH ROW
        EXECUTE FUNCTION test_fail_case_pending_deletion();
    `);

    try {
      await expect(
        caseRepo.requestCaseDeletion({
          userId,
          caseId,
          acknowledgePaidLoss: true,
          correlationId: 'corr-rollback',
        }),
      ).rejects.toThrow('simulated phase-1 failure');

      // Entitlement, open order, and case status must all remain unchanged
      const ent = await pool.query<{ status: string; revoke_reason: string | null }>(
        `SELECT status, revoke_reason FROM entitlements WHERE order_id = $1`,
        [completedOrderId],
      );
      expect(ent.rows[0]).toEqual({ status: 'active', revoke_reason: null });

      const ord = await pool.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [
        openOrderId,
      ]);
      expect(ord.rows[0]?.status).toBe('APPROVED');

      const bc = await pool.query<{ status: string }>(
        `SELECT status FROM business_cases WHERE id = $1`,
        [caseId],
      );
      expect(bc.rows[0]?.status).toBe('active');
    } finally {
      await pool.query(`
        DROP TRIGGER IF EXISTS trg_test_fail_case_pending_deletion ON business_cases;
        DROP FUNCTION IF EXISTS test_fail_case_pending_deletion();
      `);
    }
  });

  it('enforces least-privilege grants and revocations for nimphy_app and nimphy_purge on Migration 007 tables', async () => {
    const { userId, caseId, pricePointId } = await seedUserCaseAndPricePoint('role_privs');
    const orderRes = await pool.query<{ id: string }>(
      `INSERT INTO orders (user_id, case_id, price_point_id, amount_minor, currency, status)
       VALUES ($1, $2, $3, 5900, 'USD', 'CREATED')
       RETURNING id`,
      [userId, caseId, pricePointId],
    );
    const orderId = orderRes.rows[0]!.id;

    // nimphy_app: SELECT on price_points; SELECT/INSERT/UPDATE (no DELETE) on orders, payment_events, entitlements
    await withTransaction(pool, async (client) => {
      await client.query(`SET LOCAL ROLE nimphy_app`);
      const pp = await client.query(`SELECT id FROM price_points WHERE id = $1`, [pricePointId]);
      expect(pp.rows).toHaveLength(1);

      await client.query(`SAVEPOINT sp1`);
      await expect(
        client.query(
          `INSERT INTO price_points (code, amount_minor, currency) VALUES ('x', 100, 'USD')`,
        ),
      ).rejects.toMatchObject({ code: '42501' });
      await client.query(`ROLLBACK TO SAVEPOINT sp1`);

      await client.query(`SAVEPOINT sp2`);
      await expect(
        client.query(`DELETE FROM orders WHERE id = $1`, [orderId]),
      ).rejects.toMatchObject({
        code: '42501',
      });
      await client.query(`ROLLBACK TO SAVEPOINT sp2`);
    });

    // nimphy_purge: no INSERT/UPDATE/DELETE on any Migration 007 table
    await withTransaction(pool, async (client) => {
      await client.query(`SET LOCAL ROLE nimphy_purge`);
      await client.query(`SAVEPOINT sp1`);
      await expect(
        client.query(`UPDATE orders SET status = 'EXPIRED' WHERE id = $1`, [orderId]),
      ).rejects.toMatchObject({ code: '42501' });
      await client.query(`ROLLBACK TO SAVEPOINT sp1`);

      await client.query(`SAVEPOINT sp2`);
      await expect(
        client.query(
          `INSERT INTO payment_events (paypal_event_id, event_type, summary) VALUES ('e1', 't', '{}'::jsonb)`,
        ),
      ).rejects.toMatchObject({ code: '42501' });
      await client.query(`ROLLBACK TO SAVEPOINT sp2`);
    });
  });
});
