import type {
  CurrencyCode,
  PaymentCurrencyCode,
  PlanId,
  RecurringPaymentId,
  SettlementRecordId,
  SubscriptionId,
  UserId,
} from '@nimphy/domain';

export const PLAN_TIERS = ['free', 'creator', 'publisher'] as const;
export type PlanTier = (typeof PLAN_TIERS)[number];

export const PAID_PLAN_TIERS = ['creator', 'publisher'] as const;
export type PaidPlanTier = (typeof PAID_PLAN_TIERS)[number];

export const BILLING_INTERVALS = ['permanent', 'monthly', 'annual'] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

export const PAID_BILLING_INTERVALS = ['monthly', 'annual'] as const;
export type PaidBillingInterval = (typeof PAID_BILLING_INTERVALS)[number];

export const PRICING_STATUSES = ['pending_policy', 'configured'] as const;
export type PricingStatus = (typeof PRICING_STATUSES)[number];

export const QUOTA_POLICY_STATUSES = ['pending_policy', 'configured'] as const;
export type QuotaPolicyStatus = (typeof QUOTA_POLICY_STATUSES)[number];

export type PlanKey =
  | 'free_permanent'
  | 'creator_monthly'
  | 'creator_annual'
  | 'publisher_monthly'
  | 'publisher_annual';

export interface PlanPriceDefinition {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
}

export interface PlanCatalogEntry {
  readonly planKey: PlanKey;
  readonly tier: PlanTier;
  readonly displayName: string;
  readonly description: string;
  readonly billingInterval: BillingInterval;
  readonly isPermanentFree: boolean;
  readonly pricingStatus: PricingStatus;
  readonly price: PlanPriceDefinition | null;
  readonly quotaPolicyStatus: QuotaPolicyStatus;
}

export interface BillingPeriodWindow {
  readonly interval: BillingInterval;
  readonly periodStartIso: string | null;
  readonly periodEndIso: string | null;
}

export const SUBSCRIPTION_STATUSES = [
  'CREATED',
  'AUTHORIZATION_PENDING',
  'ACTIVE',
  'RENEWAL_DUE',
  'PAST_DUE',
  'RETRY_PENDING',
  'GRACE_PERIOD',
  'CANCELLED_AT_PERIOD_END',
  'CANCELLED_IMMEDIATELY',
  'EXPIRED',
  'SUSPENDED_OR_REVOKED',
] as const;

export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const NON_TERMINAL_SUBSCRIPTION_STATUSES = [
  'CREATED',
  'AUTHORIZATION_PENDING',
  'ACTIVE',
  'RENEWAL_DUE',
  'PAST_DUE',
  'RETRY_PENDING',
  'GRACE_PERIOD',
  'CANCELLED_AT_PERIOD_END',
] as const;

export type NonTerminalSubscriptionStatus = (typeof NON_TERMINAL_SUBSCRIPTION_STATUSES)[number];

export const TERMINAL_SUBSCRIPTION_STATUSES = [
  'CANCELLED_IMMEDIATELY',
  'EXPIRED',
  'SUSPENDED_OR_REVOKED',
] as const;

export type TerminalSubscriptionStatus = (typeof TERMINAL_SUBSCRIPTION_STATUSES)[number];

export type SubscriptionTransitionEvent =
  | 'PSP_SESSION_CREATED'
  | 'MANDATE_AUTHORIZED'
  | 'PERIOD_BOUNDARY_REACHED'
  | 'RENEWAL_SUCCEEDED'
  | 'DEBIT_FAILED'
  | 'RETRY_SCHEDULED'
  | 'RETRIES_EXHAUSTED'
  | 'CANCEL_AT_PERIOD_END'
  | 'CANCEL_IMMEDIATELY'
  | 'PERIOD_ENDED'
  | 'GRACE_EXPIRED'
  | 'AUTHORIZATION_EXPIRED'
  | 'MANDATE_REVOKED';

export interface SubscriptionSnapshot {
  readonly id: SubscriptionId;
  readonly userId: UserId;
  readonly planId: PlanId;
  readonly planTier: PlanTier;
  readonly billingInterval: BillingInterval;
  readonly status: SubscriptionStatus;
  readonly providerKey: string | null;
  readonly providerSubscriptionRef: string | null;
  readonly billingPeriod: BillingPeriodWindow;
  readonly gracePeriodEndsAtIso: string | null;
  readonly cancelAtPeriodEnd: boolean;
}

export const RECURRING_PAYMENT_STATUSES = [
  'INITIATED',
  'PENDING',
  'SUCCESSFUL',
  'FAILED',
  'REVERSED',
  'REFUNDED',
] as const;

export type RecurringPaymentStatus = (typeof RECURRING_PAYMENT_STATUSES)[number];

export const TERMINAL_RECURRING_PAYMENT_STATUSES = ['FAILED', 'REVERSED', 'REFUNDED'] as const;

export type TerminalRecurringPaymentStatus = (typeof TERMINAL_RECURRING_PAYMENT_STATUSES)[number];

export type RecurringPaymentTransitionEvent =
  | 'SUBMITTED_TO_PSP'
  | 'PAYMENT_SUCCEEDED'
  | 'DEBIT_FAILED'
  | 'REFUND_VERIFIED'
  | 'REVERSAL_VERIFIED';

export interface FxQuoteSnapshot {
  readonly fxSource: string;
  readonly fxRate: string;
  readonly fxTimestampIso: string;
  readonly baseUsdAmountMinor: number;
  readonly convertedInrAmountMinor: number;
  readonly roundingApplied: string;
}

export interface RecurringPaymentSnapshot {
  readonly id: RecurringPaymentId;
  readonly subscriptionId: SubscriptionId;
  readonly userId: UserId;
  readonly billingCycleNumber: number;
  readonly attemptNumber: number;
  readonly amountMinor: number;
  readonly currency: PaymentCurrencyCode;
  readonly status: RecurringPaymentStatus;
  readonly providerKey: string | null;
  readonly providerPaymentRef: string | null;
}

export interface RecurringPaymentEventEvidence {
  readonly event: RecurringPaymentTransitionEvent;
  readonly providerKey: string;
  readonly providerPaymentRef: string;
  readonly amountMinor: number;
  readonly currency: PaymentCurrencyCode;
  readonly failureCode?: string | null;
}

export const SETTLEMENT_STATUSES = [
  'SETTLEMENT_PENDING',
  'SETTLEMENT_COMPLETED',
  'SETTLEMENT_DELAYED_OR_HELD',
  'SETTLEMENT_FAILED',
  'RECONCILED_OR_DISCREPANT',
] as const;

export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

export const TERMINAL_SETTLEMENT_STATUSES = ['RECONCILED_OR_DISCREPANT'] as const;

export type TerminalSettlementStatus = (typeof TERMINAL_SETTLEMENT_STATUSES)[number];

export type SettlementTransitionEvent =
  | 'PAYOUT_CREDITED'
  | 'PAYOUT_HELD'
  | 'PAYOUT_FAILED'
  | 'HOLD_RELEASED_AND_SETTLED'
  | 'PAYOUT_REINITIATED'
  | 'RECONCILIATION_COMPLETED';

export interface SettlementSnapshot {
  readonly id: SettlementRecordId;
  readonly recurringPaymentId: RecurringPaymentId;
  readonly subscriptionId: SubscriptionId;
  readonly userId: UserId;
  readonly providerKey: string;
  readonly providerPaymentRef: string | null;
  readonly providerPayoutRef: string | null;
  readonly grossAmountMinor: number;
  readonly grossCurrency: PaymentCurrencyCode;
  readonly providerFeeMinor: number;
  readonly taxOrDeductionMinor: number;
  readonly fxRate: string | null;
  readonly netSettlementMinor: number;
  readonly settlementCurrency: PaymentCurrencyCode;
  readonly status: SettlementStatus;
  readonly reconciliationDiffMinor: number | null;
}

export interface SettlementEventEvidence {
  readonly event: SettlementTransitionEvent;
  readonly providerKey: string;
  readonly providerPaymentRef?: string | null;
  readonly providerPayoutRef?: string | null;
  readonly grossAmountMinor: number;
  readonly grossCurrency: PaymentCurrencyCode;
  readonly providerFeeMinor: number;
  readonly taxOrDeductionMinor: number;
  readonly fxRate?: string | null;
  readonly netSettlementMinor: number;
  readonly settlementCurrency: PaymentCurrencyCode;
  readonly reconciliationDiffMinor?: number | null;
}

export interface ProviderTransactionRef {
  readonly providerKey: string;
  readonly providerTransactionId: string;
  readonly providerSubscriptionRef: string | null;
}

export const PRODUCT_PILLARS = [
  'discover',
  'validate',
  'calculate',
  'create',
  'produce',
  'optimise',
] as const;

export type ProductPillar = (typeof PRODUCT_PILLARS)[number];

export const ENTITLEMENT_CAPABILITIES = [
  'calculate.run',
  'calculate.preview_dossier',
  'calculate.export_dossier',
  'ai.memo_draft',
  'discover.workspace',
  'validate.workspace',
  'create.workspace',
  'produce.workspace',
  'optimise.workspace',
] as const;

export type EntitlementCapability = (typeof ENTITLEMENT_CAPABILITIES)[number];

export const SUBSCRIPTION_ENTITLEMENT_STATUSES = ['active', 'revoked', 'expired'] as const;
export type SubscriptionEntitlementStatus = (typeof SUBSCRIPTION_ENTITLEMENT_STATUSES)[number];

export type EntitlementGrantSource =
  | 'free_tier'
  | 'subscription'
  | 'historical_case_entitlement'
  | 'denied';

export interface EntitlementGrant {
  readonly capability: EntitlementCapability;
  readonly allowed: boolean;
  readonly source: EntitlementGrantSource;
  readonly reasonCode: string;
}

export const USAGE_METRICS = [
  'calculate_runs_per_period',
  'ai_memos_per_period',
  'dossier_exports_per_period',
] as const;

export type UsageMetric = (typeof USAGE_METRICS)[number];

export interface UsageCounterSnapshot {
  readonly metric: UsageMetric;
  /** Period-scoped usage when a period boundary exists; `null` when period policy is pending/unavailable. */
  readonly used: number | null;
  readonly limit: number | null;
  readonly policyStatus: QuotaPolicyStatus;
  /** Optional clearly-labelled lifetime count (never substituted for period usage). */
  readonly lifetimeUsed?: number | null;
}

export interface QuotaCheckResult {
  readonly metric: UsageMetric;
  readonly allowed: boolean;
  /** Period-scoped usage when a period boundary is known; `null` when period is pending/unavailable. */
  readonly used: number | null;
  readonly lifetimeUsed: number | null;
  readonly limit: number | null;
  readonly remaining: number | null;
  readonly policyStatus: QuotaPolicyStatus;
  readonly periodStatus: 'determined' | 'pending_policy';
  readonly reason: string;
}

export interface EntitlementSummary {
  readonly userId: UserId;
  readonly effectivePlanTier: PlanTier;
  readonly billingInterval: BillingInterval;
  readonly subscriptionId: SubscriptionId | null;
  readonly subscriptionStatus: SubscriptionStatus | null;
  readonly isPaidActive: boolean;
  readonly pricingStatus: PricingStatus;
  readonly quotaPolicyStatus: QuotaPolicyStatus;
  readonly capabilities: Readonly<Record<EntitlementCapability, EntitlementGrant>>;
  readonly calculationQuota: QuotaCheckResult;
  readonly evaluatedAtIso: string;
}
