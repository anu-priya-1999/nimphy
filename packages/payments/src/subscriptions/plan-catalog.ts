import { PaymentConfigError } from '../errors/payment-error';
import type {
  BillingInterval,
  PlanCatalogEntry,
  PlanKey,
  PlanPriceDefinition,
  PlanTier,
  PricingStatus,
  QuotaPolicyStatus,
} from './types';

export interface PlanCatalogOverride {
  readonly price?: PlanPriceDefinition | null;
  readonly pricingStatus?: PricingStatus;
  readonly quotaPolicyStatus?: QuotaPolicyStatus;
}

export type PlanCatalogOverrides = Partial<Readonly<Record<PlanKey, PlanCatalogOverride>>>;

const BASE_PLAN_CATALOG: readonly PlanCatalogEntry[] = Object.freeze([
  Object.freeze({
    planKey: 'free_permanent',
    tier: 'free',
    displayName: 'Free',
    description:
      'Permanent free tier with meaningful CALCULATE access and configurable calculation limits.',
    billingInterval: 'permanent',
    isPermanentFree: true,
    pricingStatus: 'configured',
    price: null,
    quotaPolicyStatus: 'pending_policy',
  }),
  Object.freeze({
    planKey: 'creator_monthly',
    tier: 'creator',
    displayName: 'Creator',
    description: 'Paid monthly subscription for individual authors and creators.',
    billingInterval: 'monthly',
    isPermanentFree: false,
    pricingStatus: 'pending_policy',
    price: null,
    quotaPolicyStatus: 'pending_policy',
  }),
  Object.freeze({
    planKey: 'creator_annual',
    tier: 'creator',
    displayName: 'Creator',
    description: 'Paid annual subscription for individual authors and creators.',
    billingInterval: 'annual',
    isPermanentFree: false,
    pricingStatus: 'pending_policy',
    price: null,
    quotaPolicyStatus: 'pending_policy',
  }),
  Object.freeze({
    planKey: 'publisher_monthly',
    tier: 'publisher',
    displayName: 'Publisher',
    description: 'Paid monthly subscription for multi-title and publishing workflows.',
    billingInterval: 'monthly',
    isPermanentFree: false,
    pricingStatus: 'pending_policy',
    price: null,
    quotaPolicyStatus: 'pending_policy',
  }),
  Object.freeze({
    planKey: 'publisher_annual',
    tier: 'publisher',
    displayName: 'Publisher',
    description: 'Paid annual subscription for multi-title and publishing workflows.',
    billingInterval: 'annual',
    isPermanentFree: false,
    pricingStatus: 'pending_policy',
    price: null,
    quotaPolicyStatus: 'pending_policy',
  }),
]);

export function isValidPlanIntervalCombination(tier: PlanTier, interval: BillingInterval): boolean {
  if (tier === 'free') {
    return interval === 'permanent';
  }
  return interval === 'monthly' || interval === 'annual';
}

export function resolvePlanKey(tier: PlanTier, interval: BillingInterval): PlanKey {
  if (!isValidPlanIntervalCombination(tier, interval)) {
    throw new PaymentConfigError(
      `Invalid plan/interval combination: tier "${tier}" cannot use billing interval "${interval}"`,
    );
  }
  return `${tier}_${interval}` as PlanKey;
}

/**
 * Returns the canonical three-plan subscription catalogue (`Free`, `Creator`, `Publisher`).
 * Exact prices and quotas remain `pending_policy` unless explicitly supplied by
 * server-authoritative configuration (`STEP-027` / `OQ-015`).
 */
export function listCanonicalPlanCatalog(
  overrides?: PlanCatalogOverrides,
): readonly PlanCatalogEntry[] {
  if (!overrides) {
    return BASE_PLAN_CATALOG;
  }

  return BASE_PLAN_CATALOG.map((entry) => {
    const override = overrides[entry.planKey];
    if (!override) {
      return entry;
    }

    if (entry.isPermanentFree && override.price != null) {
      throw new PaymentConfigError('Free plan cannot have a paid price configured');
    }

    const price = entry.isPermanentFree ? null : (override.price ?? entry.price);
    const pricingStatus =
      override.pricingStatus ?? (price !== null ? 'configured' : entry.pricingStatus);
    const quotaPolicyStatus = override.quotaPolicyStatus ?? entry.quotaPolicyStatus;

    if (price !== null && (!Number.isSafeInteger(price.amountMinor) || price.amountMinor <= 0)) {
      throw new PaymentConfigError(
        `Configured price for ${entry.planKey} must be a positive integer in minor units`,
      );
    }

    return Object.freeze({
      ...entry,
      price,
      pricingStatus,
      quotaPolicyStatus,
    });
  });
}

export function getCanonicalPlan(
  tier: PlanTier,
  interval: BillingInterval,
  overrides?: PlanCatalogOverrides,
): PlanCatalogEntry {
  const key = resolvePlanKey(tier, interval);
  const found = listCanonicalPlanCatalog(overrides).find((entry) => entry.planKey === key);
  if (!found) {
    throw new PaymentConfigError(`Plan "${key}" not found in canonical catalogue`);
  }
  return found;
}
