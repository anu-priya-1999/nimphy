import type {
  CaseId,
  CurrencyCode,
  PaymentCurrencyCode,
  PaymentEventId,
  PlanId,
  RecurringPaymentId,
  SettlementRecordId,
  SubscriptionEntitlementId,
  SubscriptionId,
  UserId,
  WebhookEventId,
} from '@nimphy/domain';

export type PaymentEventProcessingStatus =
  | 'RECEIVED'
  | 'FAILED_RETRYABLE'
  | 'PROCESSED'
  | 'IGNORED'
  | 'REJECTED'
  | 'FAILED_TERMINAL';

export interface ClaimPaymentEventInput {
  readonly eventId: PaymentEventId;
  readonly nextRetryDelaySeconds: number;
  readonly maxAttempts: number;
}

export interface ClaimPaymentEventResult {
  readonly claimed: boolean;
  readonly eventId: PaymentEventId;
  readonly attemptCount: number | null;
  readonly processingStatus: PaymentEventProcessingStatus | null;
}

export interface HistoricalCaseEntitlementRepository {
  hasActiveEntitlementForCaseForUser(input: {
    readonly caseId: CaseId;
    readonly userId: UserId;
  }): Promise<boolean>;
}

export type PersistedPlanTier = 'free' | 'creator' | 'publisher';
export type PersistedBillingInterval = 'permanent' | 'monthly' | 'annual';
export type PersistedPricingStatus = 'pending_policy' | 'configured';
export type PersistedQuotaPolicyStatus = 'pending_policy' | 'configured';

export type PersistedSubscriptionStatus =
  | 'CREATED'
  | 'AUTHORIZATION_PENDING'
  | 'ACTIVE'
  | 'RENEWAL_DUE'
  | 'PAST_DUE'
  | 'RETRY_PENDING'
  | 'GRACE_PERIOD'
  | 'CANCELLED_AT_PERIOD_END'
  | 'CANCELLED_IMMEDIATELY'
  | 'EXPIRED'
  | 'SUSPENDED_OR_REVOKED';

export interface SubscriptionPlanRecord {
  readonly id: PlanId;
  readonly planKey: string;
  readonly planTier: PersistedPlanTier;
  readonly billingInterval: PersistedBillingInterval;
  readonly displayName: string;
  readonly description: string;
  readonly isPermanentFree: boolean;
  readonly isActive: boolean;
  readonly pricingStatus: PersistedPricingStatus;
  readonly amountMinor: number | null;
  readonly currency: CurrencyCode | null;
  readonly quotaPolicyStatus: PersistedQuotaPolicyStatus;
  readonly quotaConfig: Record<string, unknown>;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface SubscriptionRecord {
  readonly id: SubscriptionId;
  readonly userId: UserId;
  readonly planId: PlanId;
  readonly planTier: 'creator' | 'publisher';
  readonly billingInterval: 'monthly' | 'annual';
  readonly status: PersistedSubscriptionStatus;
  readonly providerKey: string | null;
  readonly providerSubscriptionRef: string | null;
  readonly currentPeriodStart: Date | null;
  readonly currentPeriodEnd: Date | null;
  readonly gracePeriodEndsAt: Date | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly cancelledAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface SubscriptionEntitlementRecord {
  readonly id: SubscriptionEntitlementId;
  readonly userId: UserId;
  readonly subscriptionId: SubscriptionId;
  readonly planTier: 'creator' | 'publisher';
  readonly status: 'active' | 'revoked' | 'expired';
  readonly capabilities: readonly string[];
  readonly revokeReason: string | null;
  readonly grantedAt: Date;
  readonly expiresAt: Date | null;
  readonly revokedAt: Date | null;
}

export interface CreatePendingSubscriptionInput {
  readonly userId: UserId;
  readonly planId: PlanId;
  readonly providerKey?: string | null;
}

export interface SubscriptionRepository {
  listActivePlans(): Promise<readonly SubscriptionPlanRecord[]>;
  getPlanByTierAndInterval(input: {
    readonly planTier: PersistedPlanTier;
    readonly billingInterval: PersistedBillingInterval;
  }): Promise<SubscriptionPlanRecord | null>;
  getCurrentSubscriptionForUser(userId: UserId): Promise<SubscriptionRecord | null>;
  getActiveEntitlementForUser(userId: UserId): Promise<SubscriptionEntitlementRecord | null>;
  countUserCalculationsInPeriod(input: {
    readonly userId: UserId;
    readonly periodStart?: Date | null;
  }): Promise<number>;
  createPendingSubscription(input: CreatePendingSubscriptionInput): Promise<SubscriptionRecord>;
}

export type PersistedRecurringPaymentStatus =
  | 'INITIATED'
  | 'PENDING'
  | 'SUCCESSFUL'
  | 'FAILED'
  | 'REVERSED'
  | 'REFUNDED';

export type PersistedSettlementStatus =
  | 'SETTLEMENT_PENDING'
  | 'SETTLEMENT_COMPLETED'
  | 'SETTLEMENT_DELAYED_OR_HELD'
  | 'SETTLEMENT_FAILED'
  | 'RECONCILED_OR_DISCREPANT';

export interface RecurringPaymentRecord {
  readonly id: RecurringPaymentId;
  readonly subscriptionId: SubscriptionId;
  readonly userId: UserId;
  readonly billingCycleNumber: number;
  readonly attemptNumber: number;
  readonly billingPeriodStart: Date | null;
  readonly billingPeriodEnd: Date | null;
  readonly amountMinor: number;
  readonly currency: PaymentCurrencyCode;
  readonly fxSnapshot: Record<string, unknown> | null;
  readonly status: PersistedRecurringPaymentStatus;
  readonly providerKey: string | null;
  readonly providerPaymentRef: string | null;
  readonly providerMandateRef: string | null;
  readonly failureCode: string | null;
  readonly initiatedAt: Date;
  readonly completedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateRecurringPaymentInput {
  readonly subscriptionId: SubscriptionId;
  readonly userId: UserId;
  readonly billingCycleNumber: number;
  readonly attemptNumber?: number;
  readonly billingPeriodStart?: Date | null;
  readonly billingPeriodEnd?: Date | null;
  readonly amountMinor: number;
  readonly currency: PaymentCurrencyCode;
  readonly fxSnapshot?: Record<string, unknown> | null;
  readonly providerKey?: string | null;
  readonly providerPaymentRef?: string | null;
  readonly providerMandateRef?: string | null;
}

export interface SettlementRecord {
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
  readonly status: PersistedSettlementStatus;
  readonly expectedSettlementDate: Date | null;
  readonly actualSettlementDate: Date | null;
  readonly reconciliationDiffMinor: number | null;
  readonly reconciliationNotes: string | null;
  readonly reconciledAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateSettlementRecordInput {
  readonly recurringPaymentId: RecurringPaymentId;
  readonly subscriptionId: SubscriptionId;
  readonly userId: UserId;
  readonly providerKey: string;
  readonly providerPaymentRef?: string | null;
  readonly providerPayoutRef?: string | null;
  readonly grossAmountMinor: number;
  readonly grossCurrency: PaymentCurrencyCode;
  readonly providerFeeMinor?: number;
  readonly taxOrDeductionMinor?: number;
  readonly fxRate?: string | null;
  readonly netSettlementMinor: number;
  readonly settlementCurrency: PaymentCurrencyCode;
  readonly expectedSettlementDate?: Date | null;
}

export interface WebhookEventRecord {
  readonly id: WebhookEventId;
  readonly providerKey: string;
  readonly providerEventId: string;
  readonly eventType: string;
  readonly subscriptionId: SubscriptionId | null;
  readonly recurringPaymentId: RecurringPaymentId | null;
  readonly summary: Record<string, unknown>;
  readonly rawBody: Record<string, unknown> | null;
  readonly rawBodyRedactedAt: Date | null;
  readonly processingStatus: PaymentEventProcessingStatus;
  readonly outcomeReason: string | null;
  readonly attemptCount: number;
  readonly nextRetryAt: Date | null;
  readonly lastErrorCode: string | null;
  readonly lastErrorAt: Date | null;
  readonly receivedAt: Date;
  readonly processedAt: Date | null;
}

export interface PersistWebhookEventInput {
  readonly providerKey: string;
  readonly providerEventId: string;
  readonly eventType: string;
  readonly subscriptionId?: SubscriptionId | null;
  readonly recurringPaymentId?: RecurringPaymentId | null;
  readonly summary: Record<string, unknown>;
  readonly rawBody?: Record<string, unknown> | null;
  readonly initialLeaseSeconds?: number;
}

export type PersistWebhookEventResult =
  | {
      readonly inserted: true;
      readonly event: WebhookEventRecord;
    }
  | {
      readonly inserted: false;
      readonly existing: WebhookEventRecord;
    };

export interface ClaimWebhookEventInput {
  readonly eventId: WebhookEventId;
  readonly nextRetryDelaySeconds: number;
  readonly maxAttempts: number;
}

export interface ClaimWebhookEventResult {
  readonly claimed: boolean;
  readonly eventId: WebhookEventId;
  readonly attemptCount: number | null;
  readonly processingStatus: PaymentEventProcessingStatus | null;
}

export interface SubscriptionBillingRepository {
  createRecurringPayment(input: CreateRecurringPaymentInput): Promise<RecurringPaymentRecord>;
  getRecurringPaymentByIdForUser(input: {
    readonly id: RecurringPaymentId;
    readonly userId: UserId;
  }): Promise<RecurringPaymentRecord | null>;
  listRecurringPaymentsForSubscription(input: {
    readonly subscriptionId: SubscriptionId;
    readonly userId: UserId;
  }): Promise<readonly RecurringPaymentRecord[]>;
  createSettlementRecord(input: CreateSettlementRecordInput): Promise<SettlementRecord>;
  getSettlementByRecurringPaymentId(
    recurringPaymentId: RecurringPaymentId,
  ): Promise<SettlementRecord | null>;
  getSettlementByRecurringPaymentIdForUser(input: {
    readonly recurringPaymentId: RecurringPaymentId;
    readonly userId: UserId;
  }): Promise<SettlementRecord | null>;
}
