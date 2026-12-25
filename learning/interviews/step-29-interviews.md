# STEP-029 Technical Interview Notes — Provider-Neutral Contracts & Fakes

## 1. Why did `SubscriptionProviderPort` need `PaymentCurrencyCode` instead of `CurrencyCode`?

`CurrencyCode` in `@nimphy/domain` models calculation/publishing currencies (`USD`, `EUR`, `GBP`, `CAD`, `AUD`, `JPY`). Indian UPI AutoPay operates strictly in `INR`, which is modeled in `PaymentCurrencyCode` (`SUPPORTED_PAYMENT_CURRENCIES`). Using `PaymentCurrencyCode` at the provider port boundary allows `FakeUpiAutoPayAdapter` to accept `INR` while `FakePayPalSubscriptionsAdapter` fails closed on `INR`.

## 2. Why keep `fetchWithTimeout` in `apps/web/lib/payments/` instead of `@nimphy/payments`?

`@nimphy/payments` is a pure domain/state-machine package with zero network I/O. Placing `fetchWithTimeout` in `apps/web/lib/payments/` (the server-side adapter layer where `STEP-030`/`STEP-031` HTTP adapters live) keeps `@nimphy/payments` 100% pure and deterministic.

## 3. Why separate `FakeUpiAutoPayAdapter` and `FakePayPalSubscriptionsAdapter` instead of one generic fake?

India UPI AutoPay (mandates, RBI 24h pre-debit notifications, UPI-app revocation, `INR`-only) and PayPal Subscriptions (non-`INR`, `PayPal-Request-Id` 38-char constraint, cross-border FX settlement) have fundamentally different protocols. Separate fakes validate that `SubscriptionProviderPort` accommodates both without forcing PayPal assumptions onto UPI AutoPay.

## 4. How are idempotency conflicts handled?

Both regional fake adapters store a fingerprint of the session request (`subscriptionId`, `planTier`, `billingInterval`, `currency`, `amountMinor`). Replaying the exact same `idempotencyKey` with identical parameters returns the existing session deterministically; reusing the key with mismatched parameters throws `PaymentIdempotencyConflictError` (non-retryable).

## 5. How are secrets prevented from leaking through provider errors?

`PaymentError` scrubs both `message` (`redactString`) and `details` (`redactValue`) using `@nimphy/domain`'s centralized redaction utilities, and `fetchWithTimeout` maps aborted/failed network calls to `PaymentProviderUnavailableError` so raw tokens or URLs never escape the adapter boundary.
