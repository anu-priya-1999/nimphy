# STEP-030 Implementation Record — India UPI AutoPay & Cashfree Sandbox Integration

## 1. Sandbox-Only Boundary & Eligibility Gate (`OQ-018` / `STEP-026`)

- **Implemented Adapter (`apps/web/lib/payments/cashfree/`):** Implements `CashfreeUpiAutoPaySandboxAdapter` strictly against `https://sandbox.cashfree.com/pg` (`CASHFREE_ENV=sandbox`). Production URLs, production credentials, KYC, and live customer debits are explicitly out of scope.
- **API Version Selected:** `2025-01-01` (with `2026-01-01` also accepted by config validation), matching Cashfree's documented PG Subscriptions v2 endpoints (`/pg/plans`, `/pg/subscriptions`, `/pg/subscriptions/{id}`, `/pg/subscriptions/{id}/manage`). Outbound `CASHFREE_API_VERSION` (`x-api-version`) does **not** automatically control webhook payload schemas; the `2025-01-01` webhook schema must be selected in the Cashfree Merchant Dashboard (Subscriptions Webhooks configuration).

## 2. Implemented Deliverables

- **Port & Mandate Contracts (`packages/payments/src/subscriptions/provider-port.ts`):**
  - `MandateState`, `MandatePauseRequest`/`Result`, `MandateResumeRequest`/`Result`, `RecurringDebitRequest`/`Result`, and capability-gated `pauseMandate?`, `resumeMandate?`, `initiateRecurringDebit?`.
- **UPI AutoPay RBI & Dynamic INR Helpers (`packages/payments/src/upi-autopay/rbi-rules.ts`):**
  - `evaluateUpiDebitAfaRequirement`, `evaluatePreDebitNotificationWindow`, and `computeDynamicInrQuote` (BigInt rational scaling, separate taxes).
- **Raw-Body HMAC-SHA256 Webhook Verifier (`apps/web/lib/payments/upi-webhook-signature.ts`):**
  - Constant-time `timingSafeEqual` verification over exact raw bytes (`hex` or `base64`), optional timestamp-prefixed payloads, and replay-window checks.
- **Cashfree Sandbox Adapter (`apps/web/lib/payments/cashfree/`):**
  - `config.ts`: Fail-closed sandbox-only config (`CASHFREE_ENV=sandbox`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_API_VERSION`), explicit `authorizationAmountMinor` (`100` paise / ₹1.00), `authorizationAmountRefund: true`, `afaEnabled: false`, `allowAnnualUpi: false`.
  - `amount.ts`: Exact BigInt paise ↔ major INR conversion without floating-point drift.
  - `errors.ts`: Sanitized `PaymentError` classification and secret redaction.
  - `adapter.ts`: `POST /pg/plans` (`PERIODIC`, `INR`), `POST /pg/subscriptions` (UPI-only `payment_methods: ['upi']`, `subscription_session_id` for Cashfree Hosted Checkout desktop QR / mobile UPI Intent, and `GET` reconciliation on timeout/5xx), `GET /pg/subscriptions/{id}`, `POST /pg/subscriptions/{id}/manage` (`PAUSE`, `ACTIVATE`, `CANCEL`), and fail-closed `initiateRecurringDebit` for provider-managed periodic plans.
  - `webhook.ts`: `verifyCashfreeWebhookSignature` (`x-webhook-timestamp` + rawBody, HMAC-SHA256 Base64) and `normalizeCashfreeWebhookEvent` covering all 7 Cashfree subscription webhook events.

## 3. Verification Status Distinction

1. **Implemented Adapter:** Complete in `apps/web/lib/payments/cashfree/`.
2. **Mocked Contract Tests:** Comprehensive unit/contract tests in `apps/web/lib/payments/cashfree/cashfree-adapter.test.ts` using injectable `fetchImpl`.
3. **Actual Sandbox-Tested Operations:** Completed `2026-12-28`–`2026-12-29` (superseding the `2026-12-26` pre-credential note; see §7 below and `learning/notes/step-30-notes.md`), with residual validation outstanding in the `STEP-030 Carry-Forward Checklist`.
4. **Production Eligibility & Activation:** Blocked on `OQ-018` / `STEP-026` (owner KYC, written confirmation of annual UPI AutoPay & retry policy, and account-level AFA enablement above ₹15,000).

## 4. Focused Audit & Defect Fixes (Post-Baseline)

- **Inspected:** `apps/web/lib/payments/cashfree/{adapter,config,amount,types,errors,webhook,index,cashfree-adapter.test}.ts`, `apps/web/lib/payments/fetch-with-timeout.ts`, `apps/web/lib/api/idempotency.ts`, `apps/web/lib/subscriptions/use-cases.ts`, `packages/payments/src/subscriptions/provider-port.ts`, `packages/payments/src/upi-autopay/rbi-rules.ts`, `packages/payments/src/utils/uuidv5.ts`, and `.env.example`.
- **Audit Findings (A–D):**
  - **A (Idempotency — Defect Fixed):** `CashfreeUpiAutoPaySandboxAdapter` previously omitted the `x-idempotency-key` header on mutating `POST` requests. Fixed by adding `deriveCashfreeIdempotencyKey` (using existing `deriveProviderIdempotencyKey` UUIDv5) and sending `x-idempotency-key` on `POST /pg/plans`, `POST /pg/subscriptions`, and `POST /pg/subscriptions/{id}/manage` (`PAUSE`, `ACTIVATE`, `CANCEL`) while omitting it on `GET` requests. Keys remain stable across retries of the same logical operation and distinct across separate operations/resources.
  - **B (Dynamic INR Pricing & Plan Creation — Confirmed Architecture):** Evaluated pre-created `POST /pg/plans` + `plan_details: { plan_id }` against inline `plan_details` in `POST /pg/subscriptions`. Kept pre-created plans because they are compatible with both `2025-01-01` and `2026-01-01`, deduplicate shared FX-derived INR price points via `409 plan_already_exists`, and keep subscription reconciliation decoupled from plan creation.
  - **C (Plan ID Restrictions — Defect Fixed):** `buildCashfreePlanId` previously lacked input validation and could exceed Cashfree's 40-character limit for 12+ digit `amountMinor` values on `publisher_monthly`. Fixed by validating `planTier`, `billingInterval`, and positive safe integer `amountMinor`, preserving the readable `nimphy_{tier}_{interval}_inr_{amountMinor}` format up to 40 chars, and falling back deterministically to a 37-char UUIDv5-derived ID (`nimphy_{cr|pb}_{mo|yr}_{24hex}`) above 40 chars, enforced against `/^[A-Za-z0-9._-]{1,40}$/`.
  - **D (API Version Consistency — Confirmed):** Verified `2025-01-01` (and `2026-01-01`) across all four Cashfree endpoints (`POST /pg/plans`, `POST /pg/subscriptions`, `GET /pg/subscriptions/{id}`, `POST /pg/subscriptions/{id}/manage`) and `.env.example` (`CASHFREE_API_VERSION="2025-01-01"`).
- **Official Cashfree Documentation References:**
  - Create Plan (`POST /pg/plans`, `plan_id` 1–40 chars `[A-Za-z0-9._-]`, `x-idempotency-key`, `x-api-version: 2025-01-01` / `2026-01-01`)
  - Create Subscription (`POST /pg/subscriptions`, `plan_details`, `authorization_details.payment_methods: ["upi"]`, `x-idempotency-key`)
  - Manage Subscription (`POST /pg/subscriptions/{subscription_id}/manage`, `PAUSE` / `ACTIVATE` / `CANCEL`, `x-idempotency-key`)
- **Remaining Sandbox Prerequisites:** Configure `CASHFREE_ENV=sandbox`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, and `CASHFREE_API_VERSION="2025-01-01"` in `.env.local`, configure the Cashfree Sandbox Dashboard Subscriptions Webhook endpoint to version `2025-01-01`, and execute live sandbox smoke tests (including verifying whether `ACTIVATE` requires `next_scheduled_time` in Cashfree sandbox).

## 5. Final Webhook-Version Clarification & Parser Fixes (Pre-Sandbox)

- **Webhook Version & `x-webhook-version`:** `x-webhook-version` is **not** an internal Nimphy configuration property, and `verifyCashfreeWebhookSignature` / `normalizeCashfreeWebhookEvent` do **not** require it as an HTTP request header. Webhook payload versioning (`2025-01-01`) is controlled in the Cashfree Merchant Dashboard rather than by `CASHFREE_API_VERSION`.
- **`2025-01-01` Payload Fixes (`webhook.ts` & `provider-port.ts`):**
  - Updated `normalizeCashfreeWebhookEvent` to read `data.payment_currency`, `data.refund_currency`, `data.plan_details.plan_currency`, `data.refund_amount`, `data.cf_refund_id` / `data.refund_id`, and `data.failure_details.failure_reason` used by Cashfree's `2025-01-01` flat-`data` subscription payloads.
  - Updated `NormalizedSubscriptionWebhookEvent.providerSubscriptionRef` to `string | null` so `SUBSCRIPTION_REFUND_STATUS` (which in `2025-01-01` omits `subscription_id` and correlates via `cf_payment_id` / `payment_id` / `cf_refund_id`) normalizes cleanly when a payment/refund reference is present, while still requiring `subscription_id` for all other event types.
- **Signature & Idempotency:** Confirmed `verifyCashfreeWebhookSignature` verifies `${timestamp}${rawBody}` over unmodified raw bytes using HMAC-SHA256 Base64 and `timingSafeEqual`. Confirmed `normalizeCashfreeWebhookEvent` produces deterministic `providerEventId` values across retries, backed by `(provider_key, provider_event_id)` deduplication in `packages/persistence/src/payments/webhook-event-inbox.ts` (live HTTP intake route wiring remains in `STEP-033`).

## 6. Final Cashfree Webhook Correctness & Release Verification

- **Refund Identifier & Deduplication Defect Found & Fixed:**
  - `apps/web/lib/payments/cashfree/webhook.ts` previously fell back to `refundDetails.cf_refund_id`, `data.cf_refund_id`, and `data.refund_id` when populating `providerPaymentRef`, and omitted refund identifiers from the fallback `providerEventId`.
  - Fixed `providerPaymentRef` to read only payment identifiers (`cf_payment_id`, `payment_id` from `paymentDetails`, `refundDetails`, or `data`) so refund IDs are never treated as payment identifiers.
  - Added optional `providerRefundRef?: string | null` to `NormalizedSubscriptionWebhookEvent` (`packages/payments/src/subscriptions/provider-port.ts`), populated from `cf_refund_id ?? refund_id` in `webhook.ts`, and included `providerRefundRef` in the deterministic fallback `providerEventId` so distinct refunds against the same payment at the same timestamp cannot collide.
  - Updated `SUBSCRIPTION_REFUND_STATUS` missing-`subscription_id` guard to allow normalization when either `providerPaymentRef` or `providerRefundRef` is present.
- **Currency Validation Confirmed:** Verified missing optional currency fields in `2025-01-01` payloads (`SUBSCRIPTION_REFUND_STATUS`, `SUBSCRIPTION_STATUS_CHANGED`, `SUBSCRIPTION_PAYMENT_CANCELLED`) do not cause valid events to be rejected, while explicit non-INR currencies fail closed with `PaymentProviderResponseInvalidError`.
- **Official `2025-01-01` Fixture Coverage:** Verified regression tests in `apps/web/lib/payments/cashfree/cashfree-adapter.test.ts` covering all 7 event types (`SUBSCRIPTION_STATUS_CHANGED`, `SUBSCRIPTION_AUTH_STATUS`, `SUBSCRIPTION_PAYMENT_NOTIFICATION_INITIATED`, `SUBSCRIPTION_PAYMENT_SUCCESS`, `SUBSCRIPTION_PAYMENT_FAILED`, `SUBSCRIPTION_PAYMENT_CANCELLED`, `SUBSCRIPTION_REFUND_STATUS`).
- **Verification Results:**
  - Focused tests (`apps/web/lib/payments/cashfree/cashfree-adapter.test.ts`, `apps/web/lib/payments/upi-webhook-signature.test.ts`, `packages/payments/src/subscriptions/provider-contracts.test.ts`): **3 test files, 34 tests passed**.
  - `pnpm --filter @nimphy/payments typecheck`: **passed**.
  - `pnpm --filter @nimphy/web typecheck`: **passed**.
  - `pnpm arch:check`: **passed** (23 architecture docs, 141 links, 28 ADRs, 378 source files, 1,431 import/export declarations).
  - ESLint on modified files (`provider-port.ts`, `webhook.ts`, `cashfree-adapter.test.ts`): **passed** (0 errors, 0 warnings).
  - `pnpm build`: **passed** (`next build` Next.js 16.4.5 Turbopack).
- **Remaining Sandbox Prerequisites (Historical Pre-Sandbox Baseline `2026-12-26` — Superseded by §7 on `2026-12-28`–`2026-12-29`):** No live Cashfree sandbox API or webhook delivery was executed in the initial baseline commit; sandbox API verification was subsequently completed on `2026-12-28`–`2026-12-29` as recorded in §7 below.

## 7. Sandbox API Verification Update (2026-12-28 – 2026-12-29) & STEP-030 Carry-Forward Checklist

**Status: Sandbox implementation and API verification completed; residual validation outstanding.** _(Does not block `STEP-031` research and evaluation.)_

### Sandbox Evidence Recorded

- **Plan & Subscription Creation (`2026-12-28`):** Fixed `plan_note` alphanumeric validation in `apps/web/lib/payments/cashfree/adapter.ts`; `POST /pg/plans` (`nimphy_creator_monthly_inr_19900`, `PERIODIC`, `INR`) and `POST /pg/subscriptions` succeeded in Cashfree Sandbox.
- **UPI Collect Sandbox Run (`2026-12-28`, Historical Evidence Only):** `nimphy_sub_cb82ebc56a8354b1853ded1c` (`cf_subscription_id: 1490999256851981824`) was authorized via the sandbox simulator (`testsuccess@gocash`). This is historical evidence only, not a recommendation to use Collect in production.
- **Desktop Hosted Checkout QR Simulation (`2026-12-29`):** Separate subscription `nimphy_sub_df2653b37950535e810b5f2f` (`cf_subscription_id: 1491359792706260480`) rendered the desktop Hosted Checkout QR (`AUTH` payment `11448105_127_1798535769348`, `channel: qrcode`, `PENDING`) and was authorized via Cashfree's Sandbox Simulate API (`POST /pg/simulate`, `entity: SUBS_PAYMENTS`). Subsequent server-side `GET /pg/subscriptions/nimphy_sub_df2653b37950535e810b5f2f` confirmed `subscription_status: ACTIVE`, `authorization_status: ACTIVE`, and `payment_method.upi.channel: qrcode`.
- **Important Qualifications:**
  - The desktop QR was rendered, but it was **not physically scanned using a real bank/UPI app**; the QR-channel authorization was simulated and must never be described as a real-device scan.
  - `authorization_amount_refund: true` was echoed by the provider on both sandbox `AUTH` payments, but that does **not** prove an actual refund completed; REST polling (`GET /pg/subscriptions/{id}/payments/{payment_id}`, `.../refunds`, `/pg/orders/{cf_order_id}/refunds`) does not confirm refund completion, which remains unverified.

### STEP-030 Carry-Forward Checklist

**A. Real-device UPI authorization**

- [ ] Arrange a controlled test after provider approval and activation.
- [ ] Test desktop Hosted Checkout QR with a real supported UPI application.
- [ ] Verify authorization using Cashfree's server-side subscription API.
- [ ] Test mobile UPI Intent separately where practical.
- Record the test date and non-sensitive provider evidence.

**B. ₹1 authorization refund**

- [ ] Inspect the Cashfree Merchant Dashboard or receive the corresponding verified `SUBSCRIPTION_REFUND_STATUS` webhook.
- [ ] Record actual refund ID, amount, currency, status, and verification evidence.
- [ ] Confirm actual refund completion.
- Keep this open until independently verified.

**C. Production eligibility and activation**

- [ ] Complete owner KYC/onboarding under `OQ-018` / `STEP-026`.
- [ ] Publish required production website policy pages and merchant details.
- [ ] Obtain written Cashfree confirmation of production Subscriptions API eligibility.
- [ ] Confirm mandate registration, annual UPI AutoPay eligibility, retries, and account-specific authorization requirements.
- [ ] Obtain explicit owner approval before production activation.
- [ ] Conduct controlled production smoke verification only after all gates are satisfied.
