import { Money, type CaseId, type CurrencyCode, type UserId } from '@nimphy/domain';
import {
  listCanonicalPlanCatalog,
  resolveSubscriptionEntitlements,
  type BillingInterval,
  type EntitlementSummary,
  type PlanTier,
  type PricingStatus,
  type QuotaPolicyStatus,
  type SubscriptionSnapshot,
} from '@nimphy/payments';
import type {
  HistoricalCaseEntitlementRepository,
  SubscriptionPlanRecord,
  SubscriptionRecord,
  SubscriptionRepository,
} from '@nimphy/persistence';
import { ApiProblemError } from '../api/errors';

export interface PlanCatalogItemDto {
  readonly id: string;
  readonly planKey: string;
  readonly tier: PlanTier;
  readonly billingInterval: BillingInterval;
  readonly displayName: string;
  readonly description: string;
  readonly isPermanentFree: boolean;
  readonly pricingStatus: PricingStatus;
  readonly price: {
    readonly amountMinor: number;
    readonly currency: CurrencyCode;
    readonly formatted: string;
  } | null;
  readonly quotaPolicyStatus: QuotaPolicyStatus;
}

export interface ListPlansResponseDto {
  readonly commercialModel: 'subscription_only';
  readonly plans: readonly PlanCatalogItemDto[];
}

export interface UserSubscriptionMeDto {
  readonly commercialModel: 'subscription_only';
  readonly effectivePlanTier: PlanTier;
  readonly billingInterval: BillingInterval;
  readonly subscriptionId: string | null;
  readonly subscriptionStatus: string | null;
  readonly isPaidActive: boolean;
  readonly quotaPolicyStatus: QuotaPolicyStatus;
  readonly calculationQuota: EntitlementSummary['calculationQuota'];
  readonly capabilities: EntitlementSummary['capabilities'];
  readonly evaluatedAtIso: string;
}

/**
 * Resolves the server-authoritative Free calculation limit only when quota policy
 * is explicitly marked `configured` via `NIMPHY_FREE_QUOTA_POLICY_STATUS=configured`.
 * A bare numeric `NIMPHY_FREE_CALCULATION_LIMIT` never activates enforcement while
 * policy remains `pending_policy` (pending STEP-027 / STEP-035).
 */
export function resolveFreeCalculationLimitFromEnv(
  env: Record<string, string | undefined> = process.env,
): number | null {
  const policyStatus = env.NIMPHY_FREE_QUOTA_POLICY_STATUS?.trim();
  if (policyStatus !== 'configured') {
    return null;
  }

  const raw = env.NIMPHY_FREE_CALCULATION_LIMIT?.trim();
  if (!raw) {
    return null;
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
}

function toSubscriptionSnapshot(record: SubscriptionRecord): SubscriptionSnapshot {
  return {
    id: record.id,
    userId: record.userId,
    planId: record.planId,
    planTier: record.planTier,
    billingInterval: record.billingInterval,
    status: record.status,
    providerKey: record.providerKey,
    providerSubscriptionRef: record.providerSubscriptionRef,
    billingPeriod: {
      interval: record.billingInterval,
      periodStartIso: record.currentPeriodStart ? record.currentPeriodStart.toISOString() : null,
      periodEndIso: record.currentPeriodEnd ? record.currentPeriodEnd.toISOString() : null,
    },
    gracePeriodEndsAtIso: record.gracePeriodEndsAt ? record.gracePeriodEndsAt.toISOString() : null,
    cancelAtPeriodEnd: record.cancelAtPeriodEnd,
  };
}

function mapPersistedPlanToDto(plan: SubscriptionPlanRecord): PlanCatalogItemDto {
  return {
    id: plan.id,
    planKey: plan.planKey,
    tier: plan.planTier,
    billingInterval: plan.billingInterval,
    displayName: plan.displayName,
    description: plan.description,
    isPermanentFree: plan.isPermanentFree,
    pricingStatus: plan.pricingStatus,
    price:
      plan.amountMinor !== null && plan.currency !== null
        ? {
            amountMinor: plan.amountMinor,
            currency: plan.currency,
            formatted: Money.of(plan.amountMinor, plan.currency).toFormattedString(),
          }
        : null,
    quotaPolicyStatus: plan.quotaPolicyStatus,
  };
}

/**
 * Server-authoritative listing of Nimphy's three subscription plans (`Free`, `Creator`, `Publisher`).
 * Falls back to canonical structural definitions (with `pending_policy` pricing) if no DB rows exist.
 */
export async function listSubscriptionPlansUseCase(deps: {
  readonly subscriptionRepo: SubscriptionRepository;
}): Promise<ListPlansResponseDto> {
  const rows = await deps.subscriptionRepo.listActivePlans();
  if (rows.length > 0) {
    return {
      commercialModel: 'subscription_only',
      plans: rows.map(mapPersistedPlanToDto),
    };
  }

  return {
    commercialModel: 'subscription_only',
    plans: listCanonicalPlanCatalog().map((entry) => ({
      id: entry.planKey,
      planKey: entry.planKey,
      tier: entry.tier,
      billingInterval: entry.billingInterval,
      displayName: entry.displayName,
      description: entry.description,
      isPermanentFree: entry.isPermanentFree,
      pricingStatus: entry.pricingStatus,
      price: null,
      quotaPolicyStatus: entry.quotaPolicyStatus,
    })),
  };
}

export async function getUserEntitlementSummaryUseCase(
  deps: {
    readonly subscriptionRepo: SubscriptionRepository;
    readonly historicalCaseEntitlementRepo?: HistoricalCaseEntitlementRepository;
    readonly now?: () => Date;
    readonly env?: Record<string, string | undefined>;
  },
  input: {
    readonly userId: UserId;
    readonly caseId?: CaseId;
  },
): Promise<EntitlementSummary> {
  const nowDate = deps.now ? deps.now() : new Date();
  const [subscription, hasHistoricalCaseEntitlement] = await Promise.all([
    deps.subscriptionRepo.getCurrentSubscriptionForUser(input.userId),
    input.caseId && deps.historicalCaseEntitlementRepo
      ? deps.historicalCaseEntitlementRepo.hasActiveEntitlementForCaseForUser({
          caseId: input.caseId,
          userId: input.userId,
        })
      : Promise.resolve(false),
  ]);

  const periodStart = subscription?.currentPeriodStart ?? null;
  const [periodUsed, lifetimeUsed] =
    periodStart !== null
      ? [
          await deps.subscriptionRepo.countUserCalculationsInPeriod({
            userId: input.userId,
            periodStart,
          }),
          null,
        ]
      : [
          null,
          await deps.subscriptionRepo.countUserCalculationsInPeriod({
            userId: input.userId,
          }),
        ];

  const freeLimit = resolveFreeCalculationLimitFromEnv(deps.env ?? process.env);

  return resolveSubscriptionEntitlements({
    userId: input.userId,
    subscription: subscription ? toSubscriptionSnapshot(subscription) : null,
    calculationUsage: {
      metric: 'calculate_runs_per_period',
      used: periodUsed,
      lifetimeUsed,
      limit: freeLimit,
      policyStatus: freeLimit === null ? 'pending_policy' : 'configured',
    },
    freeCalculationLimitOverride: freeLimit,
    hasHistoricalCaseDossierEntitlement: hasHistoricalCaseEntitlement,
    nowIso: nowDate.toISOString(),
  });
}

export async function getUserSubscriptionMeUseCase(
  deps: {
    readonly subscriptionRepo: SubscriptionRepository;
    readonly now?: () => Date;
    readonly env?: Record<string, string | undefined>;
  },
  input: { readonly userId: UserId },
): Promise<UserSubscriptionMeDto> {
  const summary = await getUserEntitlementSummaryUseCase(deps, { userId: input.userId });
  return {
    commercialModel: 'subscription_only',
    effectivePlanTier: summary.effectivePlanTier,
    billingInterval: summary.billingInterval,
    subscriptionId: summary.subscriptionId,
    subscriptionStatus: summary.subscriptionStatus,
    isPaidActive: summary.isPaidActive,
    quotaPolicyStatus: summary.quotaPolicyStatus,
    calculationQuota: summary.calculationQuota,
    capabilities: summary.capabilities,
    evaluatedAtIso: summary.evaluatedAtIso,
  };
}

export async function assertCalculationQuotaAllowedUseCase(
  deps: {
    readonly subscriptionRepo: SubscriptionRepository;
    readonly now?: () => Date;
    readonly env?: Record<string, string | undefined>;
  },
  input: { readonly userId: UserId },
): Promise<EntitlementSummary> {
  const summary = await getUserEntitlementSummaryUseCase(deps, { userId: input.userId });
  if (!summary.capabilities['calculate.run'].allowed) {
    throw new ApiProblemError(
      'ERR-PAY-001',
      'Calculation quota reached for your current plan. Upgrade to Creator or Publisher to continue.',
    );
  }
  return summary;
}
