# STEP-028 — Subscription Domain and Persistence Model (Remaining Schema Expansion)

## Objective

Implement the remaining subscription persistence expansion and pure recurring-payment / merchant-settlement state machines without modifying Migration `008` or historical `orders`/`entitlements` semantics:

1. Add branded domain identifiers (`RecurringPaymentId`, `SettlementRecordId`, `WebhookEventId`) to `@nimphy/domain`.
2. Implement pure, zero-I/O `recurring-payment-state-machine.ts` and `settlement-state-machine.ts` in `@nimphy/payments`, depending only on `@nimphy/domain`.
3. Create forward-only Migration `009_subscription_persistence_expansion.sql` extending `008_subscription_foundation.sql` with:
   - Confirmed recurring amount & immutable FX provenance columns on `subscriptions`.
   - `recurring_payments` table with billing-cycle attempt uniqueness and single-success-per-cycle constraint.
   - `settlement_records` table with integer minor-unit gross/fee/tax/net amounts, exact decimal `fx_rate`, and reconciliation tracking.
   - Generalized `webhook_events` provider-scoped inbox with `UNIQUE (provider_key, provider_event_id)` and append-only immutability trigger.
   - Least-privilege `nimphy_app` and `nimphy_purge` role grants.
4. Implement `@nimphy/persistence` adapters (`PgSubscriptionBillingRepository`, `persistWebhookEvent`, `claimWebhookEventForProcessing`, `fetchDueWebhookEventIds`, `redactWebhookEventRawBody`).
5. Verify with unit tests, database integration tests, typechecking, linting, formatting, documentation checks, and architecture boundary checks.
