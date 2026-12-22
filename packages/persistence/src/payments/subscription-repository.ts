import {
  parseCurrencyCode,
  parsePlanId,
  parseSubscriptionEntitlementId,
  parseSubscriptionId,
  parseUserId,
  type UserId,
} from '@nimphy/domain';
import { withTransaction } from '../db/transaction';
import type { DatabasePool, SqlQueryClient } from '../db/types';
import type {
  CreatePendingSubscriptionInput,
  PersistedBillingInterval,
  PersistedPlanTier,
  PersistedPricingStatus,
  PersistedQuotaPolicyStatus,
  PersistedSubscriptionStatus,
  SubscriptionEntitlementRecord,
  SubscriptionPlanRecord,
  SubscriptionRecord,
  SubscriptionRepository,
} from './types';

interface PlanRow {
  id: string;
  plan_key: string;
  plan_tier: PersistedPlanTier;
  billing_interval: PersistedBillingInterval;
  display_name: string;
  description: string;
  is_permanent_free: boolean;
  is_active: boolean;
  pricing_status: PersistedPricingStatus;
  amount_minor: string | number | null;
  currency: string | null;
  quota_policy_status: PersistedQuotaPolicyStatus;
  quota_config: Record<string, unknown> | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface SubscriptionRow {
  id: string;
  user_id: string;
  plan_id: string;
  plan_tier: 'creator' | 'publisher';
  billing_interval: 'monthly' | 'annual';
  status: PersistedSubscriptionStatus;
  provider_key: string | null;
  provider_subscription_ref: string | null;
  current_period_start: Date | string | null;
  current_period_end: Date | string | null;
  grace_period_ends_at: Date | string | null;
  cancel_at_period_end: boolean;
  cancelled_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface SubscriptionEntitlementRow {
  id: string;
  user_id: string;
  subscription_id: string;
  plan_tier: 'creator' | 'publisher';
  status: 'active' | 'revoked' | 'expired';
  capabilities: unknown;
  revoke_reason: string | null;
  granted_at: Date | string;
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toNullableDate(value: Date | string | null): Date | null {
  return value === null ? null : toDate(value);
}

function mapPlanRow(row: PlanRow): SubscriptionPlanRecord {
  return {
    id: parsePlanId(row.id),
    planKey: row.plan_key,
    planTier: row.plan_tier,
    billingInterval: row.billing_interval,
    displayName: row.display_name,
    description: row.description,
    isPermanentFree: row.is_permanent_free,
    isActive: row.is_active,
    pricingStatus: row.pricing_status,
    amountMinor: row.amount_minor === null ? null : Number(row.amount_minor),
    currency: row.currency === null ? null : parseCurrencyCode(row.currency),
    quotaPolicyStatus: row.quota_policy_status,
    quotaConfig: row.quota_config ?? {},
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

function mapSubscriptionRow(row: SubscriptionRow): SubscriptionRecord {
  return {
    id: parseSubscriptionId(row.id),
    userId: parseUserId(row.user_id),
    planId: parsePlanId(row.plan_id),
    planTier: row.plan_tier,
    billingInterval: row.billing_interval,
    status: row.status,
    providerKey: row.provider_key,
    providerSubscriptionRef: row.provider_subscription_ref,
    currentPeriodStart: toNullableDate(row.current_period_start),
    currentPeriodEnd: toNullableDate(row.current_period_end),
    gracePeriodEndsAt: toNullableDate(row.grace_period_ends_at),
    cancelAtPeriodEnd: row.cancel_at_period_end,
    cancelledAt: toNullableDate(row.cancelled_at),
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

function mapEntitlementRow(row: SubscriptionEntitlementRow): SubscriptionEntitlementRecord {
  const capabilities = Array.isArray(row.capabilities)
    ? row.capabilities.filter((item): item is string => typeof item === 'string')
    : [];

  return {
    id: parseSubscriptionEntitlementId(row.id),
    userId: parseUserId(row.user_id),
    subscriptionId: parseSubscriptionId(row.subscription_id),
    planTier: row.plan_tier,
    status: row.status,
    capabilities,
    revokeReason: row.revoke_reason,
    grantedAt: toDate(row.granted_at),
    expiresAt: toNullableDate(row.expires_at),
    revokedAt: toNullableDate(row.revoked_at),
  };
}

export class PgSubscriptionRepository implements SubscriptionRepository {
  constructor(private readonly client: SqlQueryClient) {}

  async listActivePlans(): Promise<readonly SubscriptionPlanRecord[]> {
    const res = await this.client.query<PlanRow>(
      `SELECT id, plan_key, plan_tier, billing_interval, display_name, description,
              is_permanent_free, is_active, pricing_status, amount_minor, currency,
              quota_policy_status, quota_config, created_at, updated_at
       FROM subscription_plans
       WHERE is_active = true
       ORDER BY
         CASE plan_tier WHEN 'free' THEN 1 WHEN 'creator' THEN 2 ELSE 3 END,
         CASE billing_interval WHEN 'permanent' THEN 1 WHEN 'monthly' THEN 2 ELSE 3 END`,
    );
    return res.rows.map(mapPlanRow);
  }

  async getPlanByTierAndInterval(input: {
    readonly planTier: PersistedPlanTier;
    readonly billingInterval: PersistedBillingInterval;
  }): Promise<SubscriptionPlanRecord | null> {
    const res = await this.client.query<PlanRow>(
      `SELECT id, plan_key, plan_tier, billing_interval, display_name, description,
              is_permanent_free, is_active, pricing_status, amount_minor, currency,
              quota_policy_status, quota_config, created_at, updated_at
       FROM subscription_plans
       WHERE plan_tier = $1 AND billing_interval = $2 AND is_active = true
       LIMIT 1`,
      [input.planTier, input.billingInterval],
    );
    const row = res.rows[0];
    return row ? mapPlanRow(row) : null;
  }

  async getCurrentSubscriptionForUser(userId: UserId): Promise<SubscriptionRecord | null> {
    const res = await this.client.query<SubscriptionRow>(
      `SELECT id, user_id, plan_id, plan_tier, billing_interval, status,
              provider_key, provider_subscription_ref, current_period_start,
              current_period_end, grace_period_ends_at, cancel_at_period_end,
              cancelled_at, created_at, updated_at
       FROM subscriptions
       WHERE user_id = $1
       ORDER BY
         CASE
           WHEN status IN (
             'CREATED', 'AUTHORIZATION_PENDING', 'ACTIVE', 'RENEWAL_DUE',
             'PAST_DUE', 'RETRY_PENDING', 'GRACE_PERIOD', 'CANCELLED_AT_PERIOD_END'
           ) THEN 0
           ELSE 1
         END,
         created_at DESC
       LIMIT 1`,
      [userId],
    );
    const row = res.rows[0];
    return row ? mapSubscriptionRow(row) : null;
  }

  async getActiveEntitlementForUser(userId: UserId): Promise<SubscriptionEntitlementRecord | null> {
    const res = await this.client.query<SubscriptionEntitlementRow>(
      `SELECT id, user_id, subscription_id, plan_tier, status, capabilities,
              revoke_reason, granted_at, expires_at, revoked_at
       FROM subscription_entitlements
       WHERE user_id = $1 AND status = 'active'
       ORDER BY granted_at DESC
       LIMIT 1`,
      [userId],
    );
    const row = res.rows[0];
    return row ? mapEntitlementRow(row) : null;
  }

  async countUserCalculationsInPeriod(input: {
    readonly userId: UserId;
    readonly periodStart?: Date | null;
  }): Promise<number> {
    const params: unknown[] = [input.userId];
    let periodClause = '';
    if (input.periodStart) {
      params.push(input.periodStart.toISOString());
      periodClause = 'AND cr.created_at >= $2';
    }

    const res = await this.client.query<{ readonly total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM calculation_runs cr
       INNER JOIN case_revisions rev ON rev.id = cr.revision_id
       INNER JOIN business_cases bc ON bc.id = rev.case_id
       WHERE bc.user_id = $1
         AND bc.status <> 'pending_deletion'
         ${periodClause}`,
      params,
    );
    return Number(res.rows[0]?.total ?? '0');
  }

  async createPendingSubscription(
    input: CreatePendingSubscriptionInput,
  ): Promise<SubscriptionRecord> {
    const run = async (client: SqlQueryClient): Promise<SubscriptionRecord> => {
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `subscription_create:${input.userId}`,
      ]);

      const planRes = await client.query<{
        id: string;
        plan_tier: 'creator' | 'publisher';
        billing_interval: 'monthly' | 'annual';
      }>(
        `SELECT id, plan_tier, billing_interval
         FROM subscription_plans
         WHERE id = $1 AND is_active = true AND is_permanent_free = false`,
        [input.planId],
      );
      const plan = planRes.rows[0];
      if (!plan) {
        throw new Error(`Paid subscription plan not found: ${input.planId}`);
      }

      const existing = await client.query<SubscriptionRow>(
        `SELECT id, user_id, plan_id, plan_tier, billing_interval, status,
                provider_key, provider_subscription_ref, current_period_start,
                current_period_end, grace_period_ends_at, cancel_at_period_end,
                cancelled_at, created_at, updated_at
         FROM subscriptions
         WHERE user_id = $1
           AND status IN (
             'CREATED', 'AUTHORIZATION_PENDING', 'ACTIVE', 'RENEWAL_DUE',
             'PAST_DUE', 'RETRY_PENDING', 'GRACE_PERIOD', 'CANCELLED_AT_PERIOD_END'
           )
         LIMIT 1`,
        [input.userId],
      );
      if (existing.rows[0]) {
        throw new Error('User already has a non-terminal subscription');
      }

      const inserted = await client.query<SubscriptionRow>(
        `INSERT INTO subscriptions (
           user_id, plan_id, plan_tier, billing_interval, status, provider_key
         )
         VALUES ($1, $2, $3, $4, 'CREATED', $5)
         RETURNING id, user_id, plan_id, plan_tier, billing_interval, status,
                   provider_key, provider_subscription_ref, current_period_start,
                   current_period_end, grace_period_ends_at, cancel_at_period_end,
                   cancelled_at, created_at, updated_at`,
        [input.userId, plan.id, plan.plan_tier, plan.billing_interval, input.providerKey ?? null],
      );

      return mapSubscriptionRow(inserted.rows[0]!);
    };

    if ('connect' in this.client) {
      return withTransaction(this.client as DatabasePool, run);
    }
    return run(this.client);
  }
}

export function createPgSubscriptionRepository(pool: DatabasePool): SubscriptionRepository {
  return new PgSubscriptionRepository(pool);
}

export function createPgSubscriptionRepositoryForTransaction(
  client: SqlQueryClient,
): SubscriptionRepository {
  return new PgSubscriptionRepository(client);
}
