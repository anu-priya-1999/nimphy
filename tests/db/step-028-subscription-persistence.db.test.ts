import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  claimWebhookEventForProcessing,
  createDatabasePool,
  createPgSubscriptionBillingRepository,
  createPgSubscriptionRepository,
  createPgUserRepository,
  fetchDueWebhookEventIds,
  persistWebhookEvent,
  redactWebhookEventRawBody,
  runMigrations,
  type DatabasePool,
} from '@nimphy/persistence';
import { createIsolatedTestDb, MIGRATIONS_DIR } from './test-helper';

describe('STEP-028 Subscription Persistence Expansion (Migration 009)', () => {
  let dropTestDb: () => Promise<void>;
  let pool: DatabasePool;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDb('step028_subscription_persistence');
    dropTestDb = isolated.dropTestDb;
    pool = createDatabasePool({ connectionString: isolated.testDbUrl });
    await runMigrations(pool, { migrationsDir: MIGRATIONS_DIR });
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (dropTestDb) await dropTestDb();
  });

  async function seedSubscription(suffix: string) {
    const userRepo = createPgUserRepository(pool);
    const subRepo = createPgSubscriptionRepository(pool);

    const provisioned = await userRepo.findOrCreateByIdpSubject({
      idpSubject: `step028_user_${suffix}`,
      email: null,
    });
    const plan = await subRepo.getPlanByTierAndInterval({
      planTier: 'creator',
      billingInterval: 'monthly',
    });
    const subscription = await subRepo.createPendingSubscription({
      userId: provisioned.user.id,
      planId: plan!.id,
      providerKey: 'cashfree_upi_autopay',
    });
    return { userId: provisioned.user.id, subscription };
  }

  it('registers Migration 009 and preserves historical orders/entitlements and Migration 008 tables', async () => {
    const migRes = await pool.query<{ version: number; name: string }>(
      `SELECT version, name FROM nimphy_meta.schema_migrations ORDER BY version ASC`,
    );
    expect(migRes.rows).toHaveLength(10);
    expect(migRes.rows[8]).toEqual({
      version: 9,
      name: 'subscription_persistence_expansion',
    });

    // Historical orders & entitlements tables remain intact
    const tablesRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name IN (
           'orders', 'entitlements', 'payment_events',
           'subscription_plans', 'subscriptions', 'subscription_entitlements',
           'recurring_payments', 'settlement_records', 'webhook_events'
         )
       ORDER BY table_name ASC`,
    );
    expect(tablesRes.rows).toHaveLength(9);
  });

  it('persists recurring_payments and settlement_records with monetary/uniqueness constraints', async () => {
    const { userId, subscription } = await seedSubscription('rp_settle');
    const billingRepo = createPgSubscriptionBillingRepository(pool);

    // Preserves confirmed recurring INR amount and FX snapshot on subscription
    await pool.query(
      `UPDATE subscriptions
       SET confirmed_amount_minor = 168500,
           confirmed_currency = 'INR',
           fx_snapshot = '{"fxSource":"test_fx","fxRate":"84.25","baseUsdAmountMinor":2000}'::jsonb
       WHERE id = $1`,
      [subscription.id],
    );

    const payment = await billingRepo.createRecurringPayment({
      subscriptionId: subscription.id,
      userId,
      billingCycleNumber: 1,
      attemptNumber: 1,
      amountMinor: 168500,
      currency: 'INR',
      providerKey: 'cashfree_upi_autopay',
      providerPaymentRef: 'cf_pay_step028_1',
    });
    expect(payment.status).toBe('INITIATED');
    expect(payment.amountMinor).toBe(168500);
    expect(payment.currency).toBe('INR');

    // Duplicate (subscription_id, billing_cycle_number, attempt_number) is rejected
    await expect(
      billingRepo.createRecurringPayment({
        subscriptionId: subscription.id,
        userId,
        billingCycleNumber: 1,
        attemptNumber: 1,
        amountMinor: 168500,
        currency: 'INR',
      }),
    ).rejects.toMatchObject({ code: '23505' });

    // Non-positive amount_minor is rejected by CHECK constraint
    await expect(
      billingRepo.createRecurringPayment({
        subscriptionId: subscription.id,
        userId,
        billingCycleNumber: 2,
        attemptNumber: 1,
        amountMinor: 0,
        currency: 'INR',
      }),
    ).rejects.toMatchObject({ code: '23514' });

    // Mark payment SUCCESSFUL
    await pool.query(
      `UPDATE recurring_payments SET status = 'SUCCESSFUL', completed_at = now() WHERE id = $1`,
      [payment.id],
    );

    // Create settlement record
    const settlement = await billingRepo.createSettlementRecord({
      recurringPaymentId: payment.id,
      subscriptionId: subscription.id,
      userId,
      providerKey: 'cashfree_upi_autopay',
      providerPaymentRef: 'cf_pay_step028_1',
      grossAmountMinor: 168500,
      grossCurrency: 'INR',
      providerFeeMinor: 3977,
      taxOrDeductionMinor: 0,
      netSettlementMinor: 164523,
      settlementCurrency: 'INR',
    });
    expect(settlement.status).toBe('SETTLEMENT_PENDING');
    expect(settlement.netSettlementMinor).toBe(164523);

    // Duplicate settlement for same recurring_payment_id is rejected
    await expect(
      billingRepo.createSettlementRecord({
        recurringPaymentId: payment.id,
        subscriptionId: subscription.id,
        userId,
        providerKey: 'cashfree_upi_autopay',
        grossAmountMinor: 168500,
        grossCurrency: 'INR',
        netSettlementMinor: 164523,
        settlementCurrency: 'INR',
      }),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('enforces provider-scoped webhook_events idempotency, immutability, redaction, and lease claims', async () => {
    const { subscription } = await seedSubscription('wh_inbox');

    const first = await persistWebhookEvent(pool, {
      providerKey: 'cashfree_upi_autopay',
      providerEventId: 'evt_shared_id_1',
      eventType: 'SUBSCRIPTION_PAYMENT_SUCCESS',
      subscriptionId: subscription.id,
      summary: { amountMinor: 168500, currency: 'INR' },
      rawBody: { sensitive: 'customer-upi-handle' },
    });
    expect(first.inserted).toBe(true);

    // Same provider + same event ID -> duplicate rejected/returned cleanly without error
    const duplicate = await persistWebhookEvent(pool, {
      providerKey: 'cashfree_upi_autopay',
      providerEventId: 'evt_shared_id_1',
      eventType: 'SUBSCRIPTION_PAYMENT_SUCCESS',
      subscriptionId: subscription.id,
      summary: { amountMinor: 168500, currency: 'INR' },
    });
    expect(duplicate.inserted).toBe(false);
    if (!duplicate.inserted && first.inserted) {
      expect(duplicate.existing.id).toBe(first.event.id);
    }

    // Different provider + same external event ID -> allowed (provider-scoped uniqueness!)
    const otherProvider = await persistWebhookEvent(pool, {
      providerKey: 'paypal_subscriptions',
      providerEventId: 'evt_shared_id_1',
      eventType: 'PAYMENT.SALE.COMPLETED',
      subscriptionId: subscription.id,
      summary: { amountMinor: 2000, currency: 'USD' },
    });
    expect(otherProvider.inserted).toBe(true);

    if (!first.inserted) return;

    // Immutability trigger blocks DELETE and summary modification
    await expect(
      pool.query(`DELETE FROM webhook_events WHERE id = $1`, [first.event.id]),
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      pool.query(`UPDATE webhook_events SET summary = '{}'::jsonb WHERE id = $1`, [first.event.id]),
    ).rejects.toMatchObject({ code: '42501' });

    // One-way raw_body redaction succeeds and prevents restoration
    const redacted = await redactWebhookEventRawBody(pool, first.event.id);
    expect(redacted).toBe(true);
    await expect(
      pool.query(`UPDATE webhook_events SET raw_body = '{"restored":true}'::jsonb WHERE id = $1`, [
        first.event.id,
      ]),
    ).rejects.toMatchObject({ code: '42501' });

    // Lease expiry + concurrent claim
    await pool.query(
      `UPDATE webhook_events SET next_retry_at = now() - interval '5 seconds' WHERE id = $1`,
      [first.event.id],
    );
    const dueIds = await fetchDueWebhookEventIds(pool, 10);
    expect(dueIds).toContain(first.event.id);

    const [c1, c2] = await Promise.all([
      claimWebhookEventForProcessing(pool, {
        eventId: first.event.id,
        nextRetryDelaySeconds: 60,
        maxAttempts: 8,
      }),
      claimWebhookEventForProcessing(pool, {
        eventId: first.event.id,
        nextRetryDelaySeconds: 60,
        maxAttempts: 8,
      }),
    ]);
    expect([c1, c2].filter((c) => c.claimed)).toHaveLength(1);
  });

  it('enforces least-privilege nimphy_app and nimphy_purge grants on Migration 009 tables', async () => {
    const privs = await pool.query<{
      rp_delete_app: boolean;
      sr_delete_app: boolean;
      we_delete_app: boolean;
      rp_insert_purge: boolean;
      sr_insert_purge: boolean;
      we_insert_purge: boolean;
    }>(
      `SELECT
         has_table_privilege('nimphy_app', 'recurring_payments', 'DELETE') AS rp_delete_app,
         has_table_privilege('nimphy_app', 'settlement_records', 'DELETE') AS sr_delete_app,
         has_table_privilege('nimphy_app', 'webhook_events', 'DELETE') AS we_delete_app,
         has_table_privilege('nimphy_purge', 'recurring_payments', 'INSERT') AS rp_insert_purge,
         has_table_privilege('nimphy_purge', 'settlement_records', 'INSERT') AS sr_insert_purge,
         has_table_privilege('nimphy_purge', 'webhook_events', 'INSERT') AS we_insert_purge`,
    );

    expect(privs.rows[0]).toEqual({
      rp_delete_app: false,
      sr_delete_app: false,
      we_delete_app: false,
      rp_insert_purge: false,
      sr_insert_purge: false,
      we_insert_purge: false,
    });

    // Verify nimphy_purge cannot SELECT webhook_events.raw_body or any Migration 009 table
    const purgeSelectPrivs = await pool.query<{
      rp_select_purge: boolean;
      sr_select_purge: boolean;
      we_select_purge: boolean;
      fx_fn_public: boolean;
      we_fn_public: boolean;
    }>(
      `SELECT
         has_table_privilege('nimphy_purge', 'recurring_payments', 'SELECT') AS rp_select_purge,
         has_table_privilege('nimphy_purge', 'settlement_records', 'SELECT') AS sr_select_purge,
         has_table_privilege('nimphy_purge', 'webhook_events', 'SELECT') AS we_select_purge,
         has_function_privilege('public', 'nimphy_enforce_subscription_fx_immutability()', 'EXECUTE') AS fx_fn_public,
         has_function_privilege('public', 'nimphy_enforce_webhook_event_immutability()', 'EXECUTE') AS we_fn_public`,
    );
    expect(purgeSelectPrivs.rows[0]).toEqual({
      rp_select_purge: false,
      sr_select_purge: false,
      we_select_purge: false,
      fx_fn_public: false,
      we_fn_public: false,
    });
  });

  it('enforces confirmed subscription FX immutability while permitting legitimate lifecycle updates', async () => {
    const { subscription } = await seedSubscription('fx_immutability');

    // Initial confirmation populates confirmed_amount_minor, confirmed_currency, and fx_snapshot
    await pool.query(
      `UPDATE subscriptions
       SET confirmed_amount_minor = 168500,
           confirmed_currency = 'INR',
           fx_snapshot = '{"fxSource":"test_fx","fxRate":"84.25","baseUsdAmountMinor":2000}'::jsonb
       WHERE id = $1`,
      [subscription.id],
    );

    // Modifying or clearing any confirmed FX field is rejected by trigger (42501)
    await expect(
      pool.query(`UPDATE subscriptions SET confirmed_amount_minor = 170000 WHERE id = $1`, [
        subscription.id,
      ]),
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      pool.query(`UPDATE subscriptions SET confirmed_currency = 'USD' WHERE id = $1`, [
        subscription.id,
      ]),
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      pool.query(
        `UPDATE subscriptions SET fx_snapshot = '{"fxRate":"90.00"}'::jsonb WHERE id = $1`,
        [subscription.id],
      ),
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      pool.query(
        `UPDATE subscriptions SET confirmed_amount_minor = NULL, confirmed_currency = NULL WHERE id = $1`,
        [subscription.id],
      ),
    ).rejects.toMatchObject({ code: '42501' });

    // Legitimate lifecycle changes remain permitted
    const lifecycleRes = await pool.query<{ status: string; cancel_at_period_end: boolean }>(
      `UPDATE subscriptions
       SET status = 'ACTIVE',
           cancel_at_period_end = true,
           updated_at = now()
       WHERE id = $1
       RETURNING status, cancel_at_period_end`,
      [subscription.id],
    );
    expect(lifecycleRes.rows[0]).toEqual({
      status: 'ACTIVE',
      cancel_at_period_end: true,
    });
  });

  it('enforces supported payment currency consistency and settlement FX constraints across repo and DB', async () => {
    const { userId, subscription } = await seedSubscription('currency_consistency');
    const billingRepo = createPgSubscriptionBillingRepository(pool);

    // Repository rejects arbitrary unsupported 3-letter uppercase currencies before hitting DB
    await expect(
      billingRepo.createRecurringPayment({
        subscriptionId: subscription.id,
        userId,
        billingCycleNumber: 1,
        amountMinor: 1000,
        currency: 'XXX' as never,
      }),
    ).rejects.toThrow(/Unsupported currency/i);

    // Direct SQL also rejects unsupported currencies via CHECK constraints (23514)
    await expect(
      pool.query(
        `UPDATE subscriptions
         SET confirmed_amount_minor = 1000,
             confirmed_currency = 'ZZZ'
         WHERE id = $1`,
        [subscription.id],
      ),
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      pool.query(
        `INSERT INTO recurring_payments (subscription_id, user_id, billing_cycle_number, amount_minor, currency)
         VALUES ($1, $2, 1, 1000, 'ZZZ')`,
        [subscription.id, userId],
      ),
    ).rejects.toMatchObject({ code: '23514' });

    // Supported international currency (USD) succeeds and cross-currency settlement requires positive fx_rate
    const usdPayment = await billingRepo.createRecurringPayment({
      subscriptionId: subscription.id,
      userId,
      billingCycleNumber: 1,
      amountMinor: 2000,
      currency: 'USD',
      providerKey: 'paypal_subscriptions',
      providerPaymentRef: 'pp_pay_usd_1',
    });

    await expect(
      billingRepo.createSettlementRecord({
        recurringPaymentId: usdPayment.id,
        subscriptionId: subscription.id,
        userId,
        providerKey: 'paypal_subscriptions',
        grossAmountMinor: 2000,
        grossCurrency: 'USD',
        netSettlementMinor: 168500,
        settlementCurrency: 'INR',
        fxRate: null,
      }),
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      billingRepo.createSettlementRecord({
        recurringPaymentId: usdPayment.id,
        subscriptionId: subscription.id,
        userId,
        providerKey: 'paypal_subscriptions',
        grossAmountMinor: 2000,
        grossCurrency: 'USD',
        netSettlementMinor: 168500,
        settlementCurrency: 'INR',
        fxRate: '0.00',
      }),
    ).rejects.toMatchObject({ code: '23514' });

    const fxSettlement = await billingRepo.createSettlementRecord({
      recurringPaymentId: usdPayment.id,
      subscriptionId: subscription.id,
      userId,
      providerKey: 'paypal_subscriptions',
      grossAmountMinor: 2000,
      grossCurrency: 'USD',
      netSettlementMinor: 168500,
      settlementCurrency: 'INR',
      fxRate: '84.2500',
    });
    expect(fxSettlement.grossCurrency).toBe('USD');
    expect(fxSettlement.settlementCurrency).toBe('INR');

    // User-scoped settlement lookup enforces tenant isolation
    const { userId: otherUserId } = await seedSubscription('other_user');
    const ownSettlement = await billingRepo.getSettlementByRecurringPaymentIdForUser({
      recurringPaymentId: usdPayment.id,
      userId,
    });
    expect(ownSettlement?.id).toBe(fxSettlement.id);
    const otherSettlement = await billingRepo.getSettlementByRecurringPaymentIdForUser({
      recurringPaymentId: usdPayment.id,
      userId: otherUserId,
    });
    expect(otherSettlement).toBeNull();
  });
});
