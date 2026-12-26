/**
 * @nimphy/payments
 * Payment state machines, capture settlement, webhook backoff, and subscription-first foundation (M-07).
 * STEP-024: pure order state machine, settleCapture decision logic, and webhook backoff.
 * STEP-025: subscription plan catalogue, lifecycle state machine, SubscriptionProviderPort, and entitlement resolver.
 * STEP-029: provider-neutral errors, UUIDv5 key derivation, hardened port contracts, and regional fake adapters.
 */

export const PAYMENTS_MODULE_NAME = 'payments';
export const PAYMENTS_MODULE_VERSION = '0.4.0';

export * from './types';
export * from './errors';
export * from './utils';
export * from './paypal';
export * from './upi-autopay';
export * from './order-state-machine';
export * from './settle-capture';
export * from './webhook-backoff';
export * from './subscriptions';
