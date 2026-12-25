import type { CreateSubscriptionSessionRequest } from './provider-port';
import type { SubscriptionStatus } from './types';

export type FakeProviderFailureMode =
  | 'none'
  | 'unavailable'
  | 'auth'
  | 'rejected'
  | 'response_invalid';

export type FakeSettlementOutcome = 'pending' | 'delayed' | 'completed' | 'failed';

/**
 * Canonical create-session fingerprint for fake adapter idempotency checks.
 *
 * Included fields: `subscriptionId`, `userId`, `planId`, `planTier`,
 * `billingInterval`, `currency`, `amountMinor`, `returnUrl`, and `cancelUrl`
 * (every field that identifies the subscriber/subscription or materially alters
 * the outbound provider request).
 *
 * Excluded fields: `correlationId` (per-attempt tracing metadata that may vary
 * across safe retries of the same logical request).
 */
export function buildCreateSessionRequestFingerprint(
  request: CreateSubscriptionSessionRequest,
): string {
  return JSON.stringify([
    request.subscriptionId,
    request.userId,
    request.planId,
    request.planTier,
    request.billingInterval,
    request.currency,
    request.amountMinor,
    request.returnUrl,
    request.cancelUrl,
  ]);
}

export function buildCancelRequestFingerprint(
  providerSubscriptionRef: string,
  cancelAtPeriodEnd: boolean,
): string {
  return JSON.stringify([providerSubscriptionRef, cancelAtPeriodEnd]);
}

/**
 * Statuses from which a recurring payment success may legitimately transition
 * the subscription back to `ACTIVE` per the documented lifecycle (doc 08 §15.2).
 * Cancelled, immediately cancelled, expired, revoked/suspended, and pending
 * authorization statuses are never reactivated by a payment event.
 */
export const RECOVERABLE_ON_PAYMENT_SUCCESS_STATUSES: ReadonlySet<SubscriptionStatus> = new Set([
  'ACTIVE',
  'RENEWAL_DUE',
  'PAST_DUE',
  'RETRY_PENDING',
  'GRACE_PERIOD',
]);

/**
 * Statuses from which a recurring debit failure transitions to `PAST_DUE`.
 * Terminal or cancelled states are preserved unchanged.
 */
export const TRANSITION_TO_PAST_DUE_ON_FAILURE_STATUSES: ReadonlySet<SubscriptionStatus> = new Set([
  'ACTIVE',
  'RENEWAL_DUE',
  'PAST_DUE',
]);
