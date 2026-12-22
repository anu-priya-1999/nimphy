import type {
  CaseId,
  CurrencyCode,
  PaymentEventId,
  PlanId,
  SubscriptionEntitlementId,
  SubscriptionId,
  UserId,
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
