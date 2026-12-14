/**
 * @nimphy/payments
 * PayPal port, payment state machines, capture settlement, and webhook inbox (M-07).
 * STEP-024: pure order state machine, settleCapture decision logic, and webhook backoff.
 */

export const PAYMENTS_MODULE_NAME = 'payments';
export const PAYMENTS_MODULE_VERSION = '0.2.0';

export * from './types';
export * from './order-state-machine';
export * from './settle-capture';
export * from './webhook-backoff';
