# STEP-029 — Reusable Provider Contracts, Hardening and Utilities

## Objective

Establish a clean, provider-neutral boundary between Nimphy's commercial domain (`@nimphy/domain`, `@nimphy/payments`) and future payment-provider integrations (`STEP-030` India UPI AutoPay, `STEP-031` International PayPal Subscriptions) without introducing live PSP HTTP calls or coupling heterogeneous provider protocols:

1. Harden `PaymentError` hierarchy (`PaymentError`, `PaymentConfigError`, `PaymentProviderAuthError`, `PaymentProviderUnavailableError`, `PaymentProviderRejectedError`, `PaymentProviderResponseInvalidError`, `PaymentUnsupportedCapabilityError`, `PaymentWebhookSignatureError`, `PaymentIdempotencyConflictError`, `isRetryablePaymentError`) with `@nimphy/domain` `redactString` / `redactValue` scrubbing.
2. Extract pure TypeScript RFC 4122/9562 `computeUuidV5` and `deriveProviderIdempotencyKey` in `packages/payments/src/utils/uuidv5.ts`.
3. Keep PayPal-specific `NIMPHY_PAYPAL_SUBSCRIPTION_NAMESPACE`, `PAYPAL_REQUEST_ID_MAX_LENGTH = 38`, and `derivePayPalSubscriptionRequestId` isolated in `packages/payments/src/paypal/request-id.ts`.
4. Harden `SubscriptionProviderPort` (`PaymentCurrencyCode` support including `INR`, `ProviderCapabilities`, `NormalizedSubscriptionWebhookEvent`, and request/capability validators) while preserving `FakeSubscriptionProviderAdapter`.
5. Implement deterministic, zero-I/O regional fake adapters: `FakeUpiAutoPayAdapter` (`INR` only, pre-debit notifications, UPI-app mandate revocation, payment failure, settlement lag) and `FakePayPalSubscriptionsAdapter` (non-INR, `PayPal-Request-Id` idempotency, suspension/revocation, renewal failure, cross-border FX settlement lag).
6. Extract provider-neutral `fetchWithTimeout` helper in `apps/web/lib/payments/fetch-with-timeout.ts` using `AbortController` and sanitized error mapping.
7. Verify with unit, contract, fake-adapter, typecheck, lint, format, docs, and architecture boundary checks.
