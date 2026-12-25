# STEP-029 Implementation Record — Provider-Neutral Utility Extraction

## 1. Original Architectural Problem

`STEP-025` introduced `SubscriptionProviderPort` and `FakeSubscriptionProviderAdapter`, while `STEP-028` added pure recurring-payment and settlement state machines plus Migration `009`. However:

- `SubscriptionProviderPort` constrained `supportedCurrencies` and `CreateSubscriptionSessionRequest.currency` to `CurrencyCode` (excluding `INR`), preventing India UPI AutoPay adapters from operating on `INR`.
- `PaymentError` only had `PaymentConfigError` without retryable vs. non-retryable classification or structured `details` redaction.
- Generic UUIDv5 key derivation and `fetchWithTimeout` had been removed with the legacy Orders v2 code in `STEP-025` and needed clean, provider-neutral re-extraction without reintroducing PayPal coupling.
- Regional fake adapters for India UPI AutoPay and International PayPal Subscriptions did not yet exist to test heterogeneous provider capabilities, idempotent replays, mandate revocation, payment failure, and settlement lag.

## 2. Chosen Extraction Boundaries & Implemented Abstractions

- **`@nimphy/payments` (pure, depends only on `@nimphy/domain`):**
  - `packages/payments/src/errors/payment-error.ts`: Expanded `PaymentError` with `retryable`, `providerKey`, `correlationId`, `redactString`/`redactValue` scrubbing, 8 typed subclasses (with `PaymentConfigError` preserving `providerKey`, `correlationId`, `details`, and `retryable: false` alongside backward-compatible plain-details construction), and `isRetryablePaymentError`.
  - `packages/payments/src/utils/uuidv5.ts`: Pure TypeScript SHA-1 + RFC 4122/9562 `computeUuidV5` and `deriveProviderIdempotencyKey` (using canonical `JSON.stringify` tuple encoding to prevent delimiter collisions).
  - `packages/payments/src/paypal/request-id.ts`: Isolated PayPal-specific `NIMPHY_PAYPAL_SUBSCRIPTION_NAMESPACE`, `PAYPAL_REQUEST_ID_MAX_LENGTH = 38`, and `derivePayPalSubscriptionRequestId`.
  - `packages/payments/src/subscriptions/provider-port.ts`: Hardened `SubscriptionProviderPort` with `PaymentCurrencyCode`, `ProviderCapabilities` (keeping `supportsCustomerMandatePause` and `supportsSettlementLookup` `false` until `STEP-030`/`STEP-031` and `STEP-037` add those port methods), `NormalizedSubscriptionWebhookEvent`, `validateCreateSubscriptionSessionRequest`, `validateCancelSubscriptionRequest`, and `validateProviderSubscriptionRef`.
  - `packages/payments/src/subscriptions/fake-adapter-support.ts`: Neutral shared fake types (`FakeProviderFailureMode`, `FakeSettlementOutcome`), canonical create/cancel request fingerprinting (`planId`, `userId`, `returnUrl`, `cancelUrl` included; `correlationId` excluded), and lifecycle recovery status sets.
  - `packages/payments/src/subscriptions/fake-upi-autopay-adapter.ts`: `FakeUpiAutoPayAdapter` (`INR` only, pre-debit notifications, UPI-app mandate revocation, deterministic create & cancel idempotency, non-reactivating terminal/cancelled lifecycle fidelity, debit failure, and validated settlement lag).
  - `packages/payments/src/subscriptions/fake-paypal-subscriptions-adapter.ts`: `FakePayPalSubscriptionsAdapter` (non-INR, `PayPal-Request-Id` create & cancel idempotency, suspension/revocation, non-reactivating terminal/cancelled lifecycle fidelity, renewal failure, and explicit FX/amount-validated settlement lag simulation).
- **`@nimphy/web` server adapter layer (`apps/web/lib/payments/`):**
  - `apps/web/lib/payments/fetch-with-timeout.ts`: Generic `fetchWithTimeout` (headers-only deadline) plus `fetchTextWithTimeout` / `fetchJsonWithTimeout` (end-to-end deadline including body consumption), enforcing HTTPS in production (loopback-only plain HTTP in dev/test), combining caller `AbortSignal` with timeout `AbortController`, distinguishing caller abort (`retryable: false`) from timeout and network errors (`retryable: true`), and redacting secrets.

## 3. Non-Goals Preserved

- No live PSP HTTP calls (`STEP-030` / `STEP-031`), no checkout UI (`STEP-032`), no webhook HTTP routes (`STEP-033`), and no database migrations.
