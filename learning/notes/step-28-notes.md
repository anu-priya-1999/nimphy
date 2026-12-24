# STEP-028 Engineering Notes — Subscription Domain & Persistence Expansion

## Key Concepts

1. **Three Independent Lifecycles (`doc 08 §15`):**

   - **Subscription (`subscriptions`):** Customer commercial relationship and access eligibility (`STEP-025`).
   - **Recurring Payment (`recurring_payments`):** Individual cycle debit attempt (`INITIATED → PENDING → SUCCESSFUL | FAILED`, `SUCCESSFUL → REFUNDED | REVERSED`).
   - **Merchant Settlement (`settlement_records`):** Bank payout & reconciliation (`SETTLEMENT_PENDING → SETTLEMENT_COMPLETED | SETTLEMENT_DELAYED_OR_HELD | SETTLEMENT_FAILED → RECONCILED_OR_DISCREPANT`).

2. **Forward-Only Migrations (`ADR-015`):**

   - Migration `009_subscription_persistence_expansion.sql` extends `008_subscription_foundation.sql` without modifying `008` or `007`.
   - `nimphy_meta.schema_migrations` verifies SHA-256 checksums on every run, so historical migrations must never be edited after release.

3. **Dynamic INR Stability (`STEP-027 OQ-015-03`):**

   - `subscriptions.confirmed_amount_minor`, `confirmed_currency`, and `fx_snapshot` store the agreed recurring amount and FX provenance at confirmation so subsequent USD/INR rate changes never silently alter active debits.

4. **Generalized Webhook Inbox (`webhook_events`):**
   - `UNIQUE (provider_key, provider_event_id)` prevents duplicate processing within a provider while isolating distinct providers.
   - `nimphy_enforce_webhook_event_immutability()` prevents `DELETE`, prevents mutating identity/summary columns, and enforces one-way `raw_body` redaction.
   - `fetchDueWebhookEventIds` uses `FOR UPDATE SKIP LOCKED` so concurrent sweepers never process the same event simultaneously.
