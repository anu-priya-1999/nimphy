import type { UserId } from '@nimphy/domain';
import { isSubscriptionAccessEligible } from './subscription-state-machine';
import {
  ENTITLEMENT_CAPABILITIES,
  type BillingInterval,
  type EntitlementCapability,
  type EntitlementGrant,
  type EntitlementSummary,
  type PlanTier,
  type QuotaCheckResult,
  type QuotaPolicyStatus,
  type SubscriptionSnapshot,
  type UsageCounterSnapshot,
} from './types';

export interface ResolveEntitlementsInput {
  readonly userId: UserId;
  readonly subscription: SubscriptionSnapshot | null;
  readonly calculationUsage?: UsageCounterSnapshot | null;
  readonly freeCalculationLimitOverride?: number | null;
  readonly hasHistoricalCaseDossierEntitlement?: boolean;
  readonly nowIso: string;
}

const FREE_CAPABILITIES: ReadonlySet<EntitlementCapability> = new Set([
  'calculate.run',
  'calculate.preview_dossier',
]);

const CREATOR_CAPABILITIES: ReadonlySet<EntitlementCapability> = new Set([
  'calculate.run',
  'calculate.preview_dossier',
  'calculate.export_dossier',
  'ai.memo_draft',
  'discover.workspace',
  'validate.workspace',
  'create.workspace',
]);

const PUBLISHER_CAPABILITIES: ReadonlySet<EntitlementCapability> = new Set(
  ENTITLEMENT_CAPABILITIES,
);

function getCapabilitiesForTier(tier: PlanTier): ReadonlySet<EntitlementCapability> {
  if (tier === 'publisher') {
    return PUBLISHER_CAPABILITIES;
  }
  if (tier === 'creator') {
    return CREATOR_CAPABILITIES;
  }
  return FREE_CAPABILITIES;
}

export function evaluateCalculationQuotaAccess(input: {
  readonly effectivePlanTier: PlanTier;
  readonly calculationUsage?: UsageCounterSnapshot | null;
  readonly freeCalculationLimitOverride?: number | null;
}): QuotaCheckResult {
  const rawUsed = input.calculationUsage?.used ?? null;
  const used = rawUsed !== null ? Math.max(0, rawUsed) : null;
  const rawLifetimeUsed = input.calculationUsage?.lifetimeUsed ?? null;
  const lifetimeUsed = rawLifetimeUsed !== null ? Math.max(0, rawLifetimeUsed) : null;
  const periodStatus = used !== null ? 'determined' : 'pending_policy';

  if (input.effectivePlanTier !== 'free') {
    const limit = input.calculationUsage?.limit ?? null;
    const policyStatus: QuotaPolicyStatus = limit !== null ? 'configured' : 'pending_policy';
    if (policyStatus === 'configured' && used === null) {
      return {
        metric: 'calculate_runs_per_period',
        allowed: false,
        used: null,
        lifetimeUsed,
        limit: Math.max(0, limit!),
        remaining: null,
        policyStatus,
        periodStatus,
        reason: 'QUOTA_PERIOD_UNAVAILABLE',
      };
    }

    const remaining = limit !== null && used !== null ? Math.max(0, limit - used) : null;
    const allowed = limit === null || (used !== null && used < limit);
    return {
      metric: 'calculate_runs_per_period',
      allowed,
      used,
      lifetimeUsed,
      limit,
      remaining,
      policyStatus,
      periodStatus,
      reason: allowed ? 'WITHIN_SUBSCRIPTION_ALLOWANCE' : 'QUOTA_EXCEEDED',
    };
  }

  const configuredLimit =
    input.freeCalculationLimitOverride !== undefined
      ? input.freeCalculationLimitOverride
      : (input.calculationUsage?.limit ?? null);

  if (configuredLimit === null) {
    return {
      metric: 'calculate_runs_per_period',
      allowed: true,
      used,
      lifetimeUsed,
      limit: null,
      remaining: null,
      policyStatus: 'pending_policy',
      periodStatus,
      reason: 'FREE_QUOTA_PENDING_POLICY',
    };
  }

  const safeLimit = Math.max(0, configuredLimit);
  if (used === null) {
    // Fail closed if a quota limit is explicitly configured without a determinable period boundary.
    return {
      metric: 'calculate_runs_per_period',
      allowed: false,
      used: null,
      lifetimeUsed,
      limit: safeLimit,
      remaining: null,
      policyStatus: 'configured',
      periodStatus,
      reason: 'FREE_QUOTA_PERIOD_UNAVAILABLE',
    };
  }

  const remaining = Math.max(0, safeLimit - used);
  const allowed = used < safeLimit;

  return {
    metric: 'calculate_runs_per_period',
    allowed,
    used,
    lifetimeUsed,
    limit: safeLimit,
    remaining,
    policyStatus: 'configured',
    periodStatus,
    reason: allowed ? 'WITHIN_FREE_ALLOWANCE' : 'FREE_CALCULATION_QUOTA_EXCEEDED',
  };
}

/**
 * Shared, provider-independent entitlement resolver used across all Nimphy pillars.
 * Derives access strictly from trusted server-side subscription state (never client flags).
 */
export function resolveSubscriptionEntitlements(
  input: ResolveEntitlementsInput,
): EntitlementSummary {
  const paidActive =
    input.subscription !== null && isSubscriptionAccessEligible(input.subscription, input.nowIso);

  const effectivePlanTier: PlanTier =
    paidActive && input.subscription ? input.subscription.planTier : 'free';
  const billingInterval: BillingInterval =
    paidActive && input.subscription ? input.subscription.billingInterval : 'permanent';

  const calculationQuota = evaluateCalculationQuotaAccess({
    effectivePlanTier,
    calculationUsage: input.calculationUsage,
    freeCalculationLimitOverride: input.freeCalculationLimitOverride,
  });

  const tierCapabilities = getCapabilitiesForTier(effectivePlanTier);
  const capabilities = {} as Record<EntitlementCapability, EntitlementGrant>;

  for (const capability of ENTITLEMENT_CAPABILITIES) {
    if (capability === 'calculate.run') {
      capabilities[capability] = {
        capability,
        allowed: calculationQuota.allowed,
        source: calculationQuota.allowed ? (paidActive ? 'subscription' : 'free_tier') : 'denied',
        reasonCode: calculationQuota.reason,
      };
      continue;
    }

    if (
      capability === 'calculate.export_dossier' &&
      !paidActive &&
      input.hasHistoricalCaseDossierEntitlement
    ) {
      capabilities[capability] = {
        capability,
        allowed: true,
        source: 'historical_case_entitlement',
        reasonCode: 'HISTORICAL_ADR018_ENTITLEMENT',
      };
      continue;
    }

    if (tierCapabilities.has(capability)) {
      capabilities[capability] = {
        capability,
        allowed: true,
        source: paidActive ? 'subscription' : 'free_tier',
        reasonCode: paidActive ? 'ACTIVE_SUBSCRIPTION' : 'FREE_TIER_INCLUDED',
      };
      continue;
    }

    capabilities[capability] = {
      capability,
      allowed: false,
      source: 'denied',
      reasonCode: 'PAID_SUBSCRIPTION_REQUIRED',
    };
  }

  return {
    userId: input.userId,
    effectivePlanTier,
    billingInterval,
    subscriptionId: input.subscription?.id ?? null,
    subscriptionStatus: input.subscription?.status ?? null,
    isPaidActive: paidActive,
    pricingStatus: paidActive ? 'configured' : 'pending_policy',
    quotaPolicyStatus: calculationQuota.policyStatus,
    capabilities,
    calculationQuota,
    evaluatedAtIso: input.nowIso,
  };
}

export function evaluateCapabilityAccess(
  summary: EntitlementSummary,
  capability: EntitlementCapability,
): EntitlementGrant {
  return summary.capabilities[capability];
}
