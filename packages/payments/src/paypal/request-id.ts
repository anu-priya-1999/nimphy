import type { SubscriptionId } from '@nimphy/domain';
import { computeUuidV5 } from '../utils/uuidv5';

/**
 * PayPal-specific UUIDv5 namespace for `PayPal-Request-Id` derivation.
 * Kept isolated in the PayPal module so UPI AutoPay PSPs are not coupled to
 * PayPal's 38-character request-id constraint.
 */
export const NIMPHY_PAYPAL_SUBSCRIPTION_NAMESPACE = '6b6f9d2a-8c3e-4d1a-9f5b-2c7e4a8d1f03';
export const PAYPAL_REQUEST_ID_MAX_LENGTH = 38;

export type PayPalSubscriptionAction = 'create_subscription' | 'cancel_subscription';

/**
 * Derives a deterministic, 36-character UUIDv5 `PayPal-Request-Id` (within PayPal's
 * 38-character limit) for PayPal Subscriptions API idempotency.
 */
export function derivePayPalSubscriptionRequestId(
  subscriptionId: SubscriptionId,
  action: PayPalSubscriptionAction,
  idempotencyKey: string,
): string {
  return computeUuidV5(
    NIMPHY_PAYPAL_SUBSCRIPTION_NAMESPACE,
    `paypal_sub|${action}|${subscriptionId}|${idempotencyKey}`,
  );
}
