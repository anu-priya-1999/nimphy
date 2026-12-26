# STEP-030 Technical Interview Preparation — India UPI AutoPay

1. **Why must `MandateState`, `SubscriptionStatus`, and `RecurringPaymentStatus` remain separate?**
   - An authorized UPI mandate proves future debit consent, not that the subscription payment succeeded. Conversely, a delayed payment callback arriving after a customer revokes a mandate in their UPI app must be recorded without silently reactivating the subscription.
2. **Why is the ₹15,000 RBI threshold evaluated on `finalCustomerDebitMinor` rather than `baseInrAmountMinor`?**
   - Under RBI's Digital Payments – E-mandate Framework (effective `2026-04-21`), Additional Factor of Authentication (AFA) applies to the actual recurring debit amount presented to the customer's bank/UPI app, which includes applicable taxes. Ordinary SaaS does not qualify for the ₹1,00,000 exception.
3. **Why does `computeDynamicInrQuote` use BigInt rational arithmetic instead of JavaScript `number`?**
   - Floating-point multiplication (`usd * fxRate`) introduces IEEE-754 rounding drift. BigInt rational scaling with explicit half-up rounding guarantees deterministic integer minor-unit (paise) results.
4. **Why does `verifyHmacSha256WebhookSignature` operate on `Uint8Array | string` raw bytes instead of parsed JSON?**
   - JSON parsing and re-serialization alters whitespace and key order, invalidating cryptographic HMAC-SHA256 signatures computed by the PSP over the exact HTTP request body bytes.
5. **Why does `CashfreeUpiAutoPaySandboxAdapter.initiateRecurringDebit` throw `PaymentUnsupportedCapabilityError`?**
   - Cashfree `PERIODIC` UPI AutoPay subscriptions are provider-managed: Cashfree handles ≥24h pre-debit notifications and automatic `1 + 3` hourly retries. Calling the on-demand charge API on a periodic plan would risk duplicate debits or protocol errors.
6. **How does `CashfreeUpiAutoPaySandboxAdapter` prevent duplicate mandates on `POST /pg/subscriptions` timeouts?**
   - It derives a deterministic `subscription_id` from `(subscriptionId, idempotencyKey)` and, when `POST /pg/subscriptions` encounters a timeout or 5xx, reconciles via `GET /pg/subscriptions/{subscription_id}` before surfacing an error.
7. **Why does `buildCashfreePlanId` embed `planTier`, `billingInterval`, and `amountMinor`?**
   - India INR quotes are dynamically derived from USD/INR rates (`OQ-015-03`). Embedding the exact `amountMinor` in `plan_id` guarantees a provider plan ID is never reused for a different confirmed INR quote.
