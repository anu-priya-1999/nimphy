# STEP-030 Prompt Archive — India UPI AutoPay & Cashfree Sandbox Integration

Implement `STEP-030` per `docs/architecture/17-implementation-roadmap.md` and the Cashfree Subscriptions SANDBOX specification:

- Preserve the provider-neutral foundation (`SubscriptionProviderPort`, `FakeUpiAutoPayAdapter`, `packages/payments/src/upi-autopay/rbi-rules.ts`, `apps/web/lib/payments/fetch-with-timeout.ts`, `apps/web/lib/payments/upi-webhook-signature.ts`).
- Implement strict sandbox-only `CashfreeUpiAutoPaySandboxAdapter` in `apps/web/lib/payments/cashfree/` against `https://sandbox.cashfree.com/pg` (`x-api-version: 2025-01-01` / `2026-01-01`) for:
  - `POST /pg/plans` (`PERIODIC`, `INR`, dynamic quote-encoded `plan_id`)
  - `POST /pg/subscriptions` (UPI-only `payment_methods: ['upi']`, `subscription_session_id` for Hosted Checkout desktop QR / mobile UPI Intent, and `GET` reconciliation on timeout/5xx)
  - `GET /pg/subscriptions/{subscription_id}` (fail-closed status mapping)
  - `POST /pg/subscriptions/{subscription_id}/manage` (`PAUSE`, `ACTIVATE`, `CANCEL` with revoked-mandate protection)
  - Provider-managed periodic debit semantics (rejecting manual `initiateRecurringDebit`)
  - Cashfree webhook signature verification (`x-webhook-timestamp` + unmodified `rawBody` HMAC-SHA256 Base64) and event normalization
- Add sandbox-only placeholder env vars to `.env.example`, comprehensive unit/contract tests in `apps/web/lib/payments/cashfree/cashfree-adapter.test.ts`, and update `docs/DESIGN.md`, architecture docs, and `learning/*`.
