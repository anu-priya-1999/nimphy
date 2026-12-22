import type { CurrencyCode, PlanId, SubscriptionId, UserId } from '@nimphy/domain';
import type { PaidBillingInterval, PaidPlanTier, SubscriptionStatus } from './types';

export interface CreateSubscriptionSessionRequest {
  readonly subscriptionId: SubscriptionId;
  readonly userId: UserId;
  readonly planId: PlanId;
  readonly planTier: PaidPlanTier;
  readonly billingInterval: PaidBillingInterval;
  readonly currency: CurrencyCode;
  readonly amountMinor: number;
  readonly returnUrl: string;
  readonly cancelUrl: string;
  readonly idempotencyKey: string;
}

export interface CreateSubscriptionSessionResult {
  readonly providerKey: string;
  readonly providerSubscriptionRef: string;
  readonly authorizationUrl: string;
  readonly providerStatus: SubscriptionStatus;
}

export interface ProviderSubscriptionStatusResult {
  readonly providerKey: string;
  readonly providerSubscriptionRef: string;
  readonly providerStatus: SubscriptionStatus;
  readonly currentPeriodStartIso: string | null;
  readonly currentPeriodEndIso: string | null;
}

export interface CancelSubscriptionRequest {
  readonly providerSubscriptionRef: string;
  readonly cancelAtPeriodEnd: boolean;
  readonly idempotencyKey: string;
}

export interface CancelSubscriptionResult {
  readonly providerKey: string;
  readonly providerSubscriptionRef: string;
  readonly providerStatus: SubscriptionStatus;
}

/**
 * Provider-independent port for recurring subscription PSPs (e.g., India UPI AutoPay,
 * International PayPal Subscriptions). Live adapters are implemented in STEP-030/031.
 */
export interface SubscriptionProviderPort {
  readonly providerKey: string;
  readonly supportedCurrencies: readonly CurrencyCode[];

  createSubscriptionSession(
    request: CreateSubscriptionSessionRequest,
  ): Promise<CreateSubscriptionSessionResult>;

  getSubscriptionStatus(providerSubscriptionRef: string): Promise<ProviderSubscriptionStatusResult>;

  cancelSubscription(request: CancelSubscriptionRequest): Promise<CancelSubscriptionResult>;
}
