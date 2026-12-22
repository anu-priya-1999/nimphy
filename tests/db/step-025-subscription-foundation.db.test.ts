import { Money, parseCaseId } from '@nimphy/domain';
import {
  createDatabasePool,
  createPgHistoricalCaseEntitlementRepository,
  createPgSubscriptionRepository,
  createPgUserRepository,
  runMigrations,
  type DatabasePool,
} from '@nimphy/persistence';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIsolatedTestDb, MIGRATIONS_DIR } from './test-helper';

describe('STEP-025 Subscription Foundation Schema & Repository (PostgreSQL)', () => {
  let dropTestDb: () => Promise<void>;
  let pool: DatabasePool;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDb('step025_subscriptions');
    dropTestDb = isolated.dropTestDb;
    pool = createDatabasePool({ connectionString: isolated.testDbUrl });
    await runMigrations(pool, { migrationsDir: MIGRATIONS_DIR });
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
    if (dropTestDb) {
      await dropTestDb();
    }
  });

  it('seeds the three-plan catalogue (5 entries) with pending_policy pricing for paid plans', async () => {
    const repo = createPgSubscriptionRepository(pool);
    const plans = await repo.listActivePlans();

    expect(plans).toHaveLength(5);
    expect(plans.map((p) => p.planKey)).toEqual([
      'free_permanent',
      'creator_monthly',
      'creator_annual',
      'publisher_monthly',
      'publisher_annual',
    ]);

    const free = plans.find((p) => p.planKey === 'free_permanent')!;
    expect(free.isPermanentFree).toBe(true);
    expect(free.amountMinor).toBeNull();
    expect(free.currency).toBeNull();
    expect(free.quotaPolicyStatus).toBe('pending_policy');

    for (const paid of plans.filter((p) => !p.isPermanentFree)) {
      expect(paid.pricingStatus).toBe('pending_policy');
      expect(paid.amountMinor).toBeNull();
      expect(paid.currency).toBeNull();
    }
  });

  it('enforces subscription plan and single non-terminal subscription constraints', async () => {
    const userRepo = createPgUserRepository(pool);
    const subRepo = createPgSubscriptionRepository(pool);

    const provisioned = await userRepo.findOrCreateByIdpSubject({
      idpSubject: `sub_test_${Date.now()}`,
      email: null,
    });
    const userId = provisioned.user.id;

    const freePlan = await subRepo.getPlanByTierAndInterval({
      planTier: 'free',
      billingInterval: 'permanent',
    });
    expect(freePlan).not.toBeNull();

    await expect(
      subRepo.createPendingSubscription({
        userId,
        planId: freePlan!.id,
      }),
    ).rejects.toThrow(/Paid subscription plan not found/);

    const creatorMonthly = await subRepo.getPlanByTierAndInterval({
      planTier: 'creator',
      billingInterval: 'monthly',
    });
    expect(creatorMonthly).not.toBeNull();

    const created = await subRepo.createPendingSubscription({
      userId,
      planId: creatorMonthly!.id,
      providerKey: 'fake_subscription_provider',
    });
    expect(created.status).toBe('CREATED');
    expect(created.planTier).toBe('creator');
    expect(created.billingInterval).toBe('monthly');

    await expect(
      subRepo.createPendingSubscription({
        userId,
        planId: creatorMonthly!.id,
      }),
    ).rejects.toThrow(/already has a non-terminal subscription/);

    const current = await subRepo.getCurrentSubscriptionForUser(userId);
    expect(current?.id).toBe(created.id);
  });

  it('counts user calculations excluding pending_deletion cases and enforces least-privilege grants', async () => {
    const userRepo = createPgUserRepository(pool);
    const subRepo = createPgSubscriptionRepository(pool);
    const provisioned = await userRepo.findOrCreateByIdpSubject({
      idpSubject: `sub_calc_count_${Date.now()}`,
      email: null,
    });
    const userId = provisioned.user.id;

    const count = await subRepo.countUserCalculationsInPeriod({ userId });
    expect(count).toBe(0);

    // Verify nimphy_app cannot DELETE from subscriptions or INSERT into subscription_plans
    const appPrivs = await pool.query<{
      can_insert_plans: boolean;
      can_delete_subs: boolean;
      can_delete_entitlements: boolean;
    }>(
      `SELECT
         has_table_privilege('nimphy_app', 'subscription_plans', 'INSERT') AS can_insert_plans,
         has_table_privilege('nimphy_app', 'subscriptions', 'DELETE') AS can_delete_subs,
         has_table_privilege('nimphy_app', 'subscription_entitlements', 'DELETE') AS can_delete_entitlements`,
    );
    expect(appPrivs.rows[0]).toEqual({
      can_insert_plans: false,
      can_delete_subs: false,
      can_delete_entitlements: false,
    });

    // Verify Money minor-unit assumption remains intact
    expect(Money.of(1000, 'USD').amountMinor).toBe(1000);
  });

  it('excludes pending_deletion cases and filters by periodStart in countUserCalculationsInPeriod', async () => {
    const userRepo = createPgUserRepository(pool);
    const subRepo = createPgSubscriptionRepository(pool);
    const provisioned = await userRepo.findOrCreateByIdpSubject({
      idpSubject: `sub_period_count_${Date.now()}`,
      email: null,
    });
    const userId = provisioned.user.id;

    // Seed a published rule pack, two cases (one active, one pending_deletion), revisions, and runs
    const rulePackId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    await pool.query(
      `INSERT INTO rule_packs (
         id, pack_key, version, status, marketplace, format, currency,
         effective_from, source_ref, source_retrieved_at, content, content_hash
       ) VALUES (
         $1, 'TEST_SUB_PACK', '1.0.0', 'published', 'TEST_MARKETPLACE', 'ebook', 'USD',
         '2026-01-01', 'https://example.test/rules', '2026-01-01T00:00:00Z', '{}'::jsonb, 'sha256:${'a'.repeat(64)}'
       ) ON CONFLICT (id) DO NOTHING`,
      [rulePackId],
    );

    const activeCaseId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
    const deletedCaseId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
    await pool.query(
      `INSERT INTO business_cases (id, user_id, title, status)
       VALUES ($1, $3, 'Active Case', 'active'),
              ($2, $3, 'Deleted Case', 'pending_deletion')`,
      [activeCaseId, deletedCaseId, userId],
    );

    const activeRevId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
    const deletedRevId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
    await pool.query(
      `INSERT INTO case_revisions (id, case_id, revision_no, inputs_schema_version, inputs_hash, inputs)
       VALUES ($1, $3, 1, 2, 'sha256:${'b'.repeat(64)}', '{}'::jsonb),
              ($2, $4, 1, 2, 'sha256:${'c'.repeat(64)}', '{}'::jsonb)`,
      [activeRevId, deletedRevId, activeCaseId, deletedCaseId],
    );

    await pool.query(
      `INSERT INTO calculation_runs (
         id, revision_id, rule_pack_id, engine_version, request_params_hash,
         scenario_params, results, trace, results_hash, created_at
       ) VALUES
         ('dddddddd-dddd-4ddd-8ddd-ddddddddddd1', $1, $3, '0.2.0', 'sha256:${'1'.repeat(64)}', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'sha256:${'1'.repeat(64)}', '2026-11-15T00:00:00Z'),
         ('dddddddd-dddd-4ddd-8ddd-ddddddddddd2', $1, $3, '0.2.0', 'sha256:${'2'.repeat(64)}', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'sha256:${'2'.repeat(64)}', '2026-12-10T00:00:00Z'),
         ('dddddddd-dddd-4ddd-8ddd-ddddddddddd3', $2, $3, '0.2.0', 'sha256:${'3'.repeat(64)}', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'sha256:${'3'.repeat(64)}', '2026-12-15T00:00:00Z')`,
      [activeRevId, deletedRevId, rulePackId],
    );

    // Lifetime count excludes pending_deletion case (2 active runs, 1 deleted run excluded)
    expect(await subRepo.countUserCalculationsInPeriod({ userId })).toBe(2);

    // Period-scoped count excludes both pending_deletion and runs before periodStart
    expect(
      await subRepo.countUserCalculationsInPeriod({
        userId,
        periodStart: new Date('2026-12-01T00:00:00Z'),
      }),
    ).toBe(1);
  });

  it('serializes concurrent createPendingSubscription calls via advisory lock', async () => {
    const userRepo = createPgUserRepository(pool);
    const subRepo = createPgSubscriptionRepository(pool);
    const provisioned = await userRepo.findOrCreateByIdpSubject({
      idpSubject: `sub_concurrent_${Date.now()}`,
      email: null,
    });
    const userId = provisioned.user.id;

    const creatorMonthly = await subRepo.getPlanByTierAndInterval({
      planTier: 'creator',
      billingInterval: 'monthly',
    });
    expect(creatorMonthly).not.toBeNull();

    const results = await Promise.allSettled([
      subRepo.createPendingSubscription({
        userId,
        planId: creatorMonthly!.id,
        providerKey: 'fake_subscription_provider',
      }),
      subRepo.createPendingSubscription({
        userId,
        planId: creatorMonthly!.id,
        providerKey: 'fake_subscription_provider',
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String((rejected[0] as PromiseRejectedResult).reason)).toMatch(
      /already has a non-terminal subscription/,
    );

    const rowCount = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM subscriptions WHERE user_id = $1`,
      [userId],
    );
    expect(Number(rowCount.rows[0]?.total ?? '0')).toBe(1);
  });

  it('queries historical per-case entitlements read-only with user and case ownership', async () => {
    const userRepo = createPgUserRepository(pool);
    const owner = await userRepo.findOrCreateByIdpSubject({
      idpSubject: `hist_owner_${Date.now()}`,
      email: null,
    });
    const otherUser = await userRepo.findOrCreateByIdpSubject({
      idpSubject: `hist_other_${Date.now()}`,
      email: null,
    });

    const activeCaseId = parseCaseId('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1');
    const revokedCaseId = parseCaseId('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2');
    await pool.query(
      `INSERT INTO business_cases (id, user_id, title, status)
       VALUES ($1, $3, 'Historical Entitled Case', 'active'),
              ($2, $3, 'Historical Revoked Case', 'active')`,
      [activeCaseId, revokedCaseId, owner.user.id],
    );

    const pricePointId = 'aaaaaaaa-0000-4000-8000-000000000001';
    await pool.query(
      `INSERT INTO price_points (id, code, amount_minor, currency, active)
       VALUES ($1, 'hist_dossier_usd', 5900, 'USD', false)`,
      [pricePointId],
    );

    const orderActiveId = 'ffffffff-ffff-4fff-8fff-fffffffffff1';
    const orderRevokedId = 'ffffffff-ffff-4fff-8fff-fffffffffff2';
    await pool.query(
      `INSERT INTO orders (id, user_id, case_id, price_point_id, amount_minor, currency, status)
       VALUES ($1, $3, $4, $6, 5900, 'USD', 'COMPLETED'),
              ($2, $3, $5, $6, 5900, 'USD', 'REFUNDED')`,
      [orderActiveId, orderRevokedId, owner.user.id, activeCaseId, revokedCaseId, pricePointId],
    );

    await pool.query(
      `INSERT INTO entitlements (id, user_id, case_id, order_id, scope, status, revoke_reason, revoked_at)
       VALUES ('99999999-9999-4999-8999-999999999991', $1, $2, $3, 'dossier_export', 'active', NULL, NULL),
              ('99999999-9999-4999-8999-999999999992', $1, $4, $5, 'dossier_export', 'revoked', 'refund', now())`,
      [owner.user.id, activeCaseId, orderActiveId, revokedCaseId, orderRevokedId],
    );

    const histRepo = createPgHistoricalCaseEntitlementRepository(pool);
    expect(
      await histRepo.hasActiveEntitlementForCaseForUser({
        caseId: activeCaseId,
        userId: owner.user.id,
      }),
    ).toBe(true);
    expect(
      await histRepo.hasActiveEntitlementForCaseForUser({
        caseId: revokedCaseId,
        userId: owner.user.id,
      }),
    ).toBe(false);
    expect(
      await histRepo.hasActiveEntitlementForCaseForUser({
        caseId: activeCaseId,
        userId: otherUser.user.id,
      }),
    ).toBe(false);
  });
});
