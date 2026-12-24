# STEP-028 Implementation Record — Subscription Domain & Persistence Expansion

## 1. Summary

STEP-028 extends Nimphy's subscription-first commercial foundation (`STEP-025`) with pure recurring-payment and merchant-settlement state machines in `@nimphy/payments`, forward-only Migration `009_subscription_persistence_expansion.sql`, and persistence adapters in `@nimphy/persistence`.

## 2. Changes Implemented

### `@nimphy/domain`

- Added `RecurringPaymentId`, `SettlementRecordId`, and `WebhookEventId` branded types, parsers (`parse*`), and type guards (`is*`) in `packages/domain/src/identifiers/branded-ids.ts`.

### `@nimphy/payments`

- `packages/payments/src/subscriptions/types.ts`: Added `RecurringPaymentTransitionEvent`, `RecurringPaymentSnapshot`, `RecurringPaymentEventEvidence`, `FxQuoteSnapshot`, `SETTLEMENT_STATUSES`, `SettlementStatus`, `SettlementTransitionEvent`, `SettlementSnapshot`, and `SettlementEventEvidence`.
- `packages/payments/src/subscriptions/recurring-payment-state-machine.ts`: Pure state machine (`evaluateRecurringPaymentTransition`, `isTerminalRecurringPaymentStatus`, `applyRecurringPaymentEvent`) covering `INITIATED → PENDING → SUCCESSFUL | FAILED` and `SUCCESSFUL → REFUNDED | REVERSED` with strict integer minor-unit and 3-letter uppercase ISO currency checks and idempotent duplicate/delayed handling.
- `packages/payments/src/subscriptions/settlement-state-machine.ts`: Pure state machine (`evaluateSettlementTransition`, `isTerminalSettlementStatus`, `applySettlementEvent`) covering `SETTLEMENT_PENDING`, `SETTLEMENT_COMPLETED`, `SETTLEMENT_DELAYED_OR_HELD`, `SETTLEMENT_FAILED`, and `RECONCILED_OR_DISCREPANT`, enforcing `affectsCustomerAccess: false`.

### `@nimphy/persistence`

- `packages/persistence/migrations/009_subscription_persistence_expansion.sql`: Forward-only migration adding FX provenance columns on `subscriptions`, creating `recurring_payments`, `settlement_records`, and generalized `webhook_events` with `nimphy_enforce_webhook_event_immutability()`, and enforcing least-privilege grants (`nimphy_app`: no `DELETE`; `nimphy_purge`: no `INSERT/UPDATE/DELETE`).
- `packages/persistence/src/payments/subscription-billing-repository.ts`: `PgSubscriptionBillingRepository` for `recurring_payments` and `settlement_records`.
- `packages/persistence/src/payments/webhook-event-inbox.ts`: `persistWebhookEvent`, `claimWebhookEventForProcessing`, `fetchDueWebhookEventIds` (`FOR UPDATE SKIP LOCKED`), and `redactWebhookEventRawBody`.

## 3. Non-Goals Preserved

- No live PSP APIs (Cashfree, Razorpay, PayPal Subscriptions), no checkout UI, no FX API calls, and no modifications to Migration `008` or historical `orders`/`entitlements` semantics.
