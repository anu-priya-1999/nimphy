# STEP-028 Technical Interview Preparation

## 1. Why is a recurring payment modelled separately from a subscription?

**Answer:** A `subscription` represents the customer's ongoing commercial agreement and entitlement lifecycle (`ACTIVE`, `PAST_DUE`, `GRACE_PERIOD`, `CANCELLED_AT_PERIOD_END`, `EXPIRED`). A `recurring_payment` represents a single billing-cycle debit attempt (`INITIATED`, `PENDING`, `SUCCESSFUL`, `FAILED`, `REFUNDED`, `REVERSED`). One subscription can have many recurring payments over time (monthly/annual renewals and retry attempts). Separating them prevents retry/debit failures from corrupting subscription period boundaries and allows multiple attempt rows per billing cycle while enforcing at most one `SUCCESSFUL` payment per `(subscription_id, billing_cycle_number)`.

## 2. Why must payment collection be separated from merchant settlement?

**Answer:** A customer debit succeeding (`recurring_payments.status = 'SUCCESSFUL'`) only means the PSP authorized/captured the customer's funds; it does not mean money has settled into Nimphy's Indian bank account (`settlement_records.status = 'SETTLEMENT_COMPLETED'`). Settlement can be delayed, held for compliance, or fail payout (`SETTLEMENT_DELAYED_OR_HELD`, `SETTLEMENT_FAILED`) or have fee/FX discrepancies (`RECONCILED_OR_DISCREPANT`). Customer access must depend solely on verified subscription/payment state (`affectsCustomerAccess: false` on settlement transitions), never on bank settlement timing.

## 3. How does provider-scoped webhook idempotency work in `webhook_events`?

**Answer:** Different payment providers can generate overlapping or colliding external event IDs (e.g., `evt_123`). Using `UNIQUE (provider_key, provider_event_id)` scopes uniqueness to each provider. On ingestion, `persistWebhookEvent` uses `INSERT ... ON CONFLICT (provider_key, provider_event_id) DO NOTHING RETURNING ...`. If a conflict occurs, it reads the existing row and judges whether processing is needed by `processing_status` (`RECEIVED`/`FAILED_RETRYABLE` with expired lease vs final `PROCESSED`/`IGNORED`/`REJECTED`), avoiding the classic bug of dropping failed events on redelivery.

## 4. How do pure state machines improve testability and safety?

**Answer:** Both `recurring-payment-state-machine.ts` and `settlement-state-machine.ts` have zero I/O, zero `Date.now()`, zero database imports, and depend only on `@nimphy/domain`. Every valid, invalid, duplicate, delayed, and currency-mismatch scenario can be exhaustively tested in milliseconds without mocking databases or HTTP clients, and the exact same pure decision logic can be reused by API handlers, webhook processors, and reconciliation jobs.

## 5. Why do financial records use integer minor units and exact decimal strings instead of floats?

**Answer:** IEEE-754 floating-point numbers cannot represent base-10 fractions like `0.10` or `0.01` without rounding drift. Storing `amount_minor`, `gross_amount_minor`, `provider_fee_minor`, `tax_or_deduction_minor`, `net_settlement_minor`, and `reconciliation_diff_minor` as PostgreSQL `bigint` / TypeScript safe integers alongside explicit 3-letter ISO currency codes—and storing `fx_rate` as a validated decimal string—ensures exact arithmetic and auditable reconciliation.
