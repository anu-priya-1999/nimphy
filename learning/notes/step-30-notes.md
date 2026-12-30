# STEP-030 Engineering Reference Notes

- **Dependency Boundary:** `packages/payments/src/upi-autopay/` depends strictly on `@nimphy/domain` and internal `@nimphy/payments` modules (zero `node:crypto`, zero network, zero `Date.now()`). Server-side `node:crypto` HMAC verification and Cashfree HTTP calls live in `apps/web/lib/payments/` and `apps/web/lib/payments/cashfree/`.
- **Cashfree Sandbox API:** `https://sandbox.cashfree.com/pg`, `x-api-version: 2025-01-01` (or `2026-01-01`), `x-client-id`, `x-client-secret`. Note that `CASHFREE_API_VERSION` only sets `x-api-version` on outbound API requests; webhook payload version (`2025-01-01`) is selected in the Cashfree Merchant Dashboard, and `x-webhook-version` is neither an internal Nimphy config property nor required by `verifyCashfreeWebhookSignature`.
- **Hosted Checkout & QR/Intent:** `POST /pg/subscriptions` returns `subscription_session_id` for Cashfree's Hosted Checkout (`subscriptionsCheckout`), which presents dynamic UPI AutoPay QR on desktop and UPI Intent on mobile. Nimphy never generates static or custom UPI QR strings.
- **Provider-Managed Periodic Debits & Retries:** Cashfree `PERIODIC` plans manage pre-debit notifications (≥24h, up to 7 attempts) and automatic retries (`1 + 3` hourly attempts for eligible temporary failures; zero retries for revoked mandates or regulatory blocks). `initiateRecurringDebit` throws `PaymentUnsupportedCapabilityError` so periodic subscriptions are never double-charged manually.
- **Dynamic INR Integrity:** `buildCashfreePlanId` embeds `planTier`, `billingInterval`, and exact `amountMinor` so a plan ID is never reused across different dynamic INR quotes, while enforcing Cashfree's 1–40 character `[A-Za-z0-9._-]` constraint (with deterministic UUIDv5 compact fallback above 40 characters). `paiseToInrMajorAmount` / `inrMajorToPaise` use BigInt/string arithmetic with zero float drift.
- **Idempotency Headers:** `deriveCashfreeIdempotencyKey` derives deterministic UUIDv5 `x-idempotency-key` headers from `(operation, targetRef, request.idempotencyKey)` for `POST /pg/plans`, `POST /pg/subscriptions`, and `POST /pg/subscriptions/{id}/manage`, keeping retries stable and preventing cross-operation key reuse (`GET` requests omit the header).
- **Regulatory Baseline:** RBI _Digital Payments – E-mandate Framework, 2026_ (`Id=13374`, effective `2026-04-21`): ₹15,000 (`1,500,000` paise) no-AFA limit for ordinary SaaS; `afaEnabled` defaults to `false` and fails closed above ₹15,000.
- **Cashfree UPI Collect Deprecation Policy:** Per Cashfree's UPI AutoPay documentation (`https://cashfreepayments-d00050e9.mintlify.dev/docs/payments/subscription/upi-autopay`), since **28 February 2026**, new UPI Collect mandates are not supported on Android or desktop for most merchant categories. Nimphy must rely on Hosted Checkout's **QR (desktop)** / **Intent (mobile)** flow rather than Collect.
- **Sandbox Evidence — Original Collect Baseline (`2026-12-28`, Preserved):**
  - Plan: `nimphy_creator_monthly_inr_19900` (₹199/month, `PERIODIC`, `INR`).
  - Subscription: `nimphy_sub_cb82ebc56a8354b1853ded1c` (`cf_subscription_id: 1490999256851981824`), `subscription_status: ACTIVE`, `authorization_status: ACTIVE`.
  - Payment history (`GET /pg/subscriptions/nimphy_sub_cb82ebc56a8354b1853ded1c/payments`): 3 `AUTH` attempts — (1) `11448105_916_1798468075234` (`channel: qrcode`, `FAILED`: `"No action performed by customer"`), (2) `11448105_519_1798468291594` (`channel: collect`, `FAILED`: `"No action performed by customer"`), (3) `11448105_459_1798468439309` (`channel: collect`, `upi_id: testsuccess@gocash`, `SUCCESS`, `authorization_reference: 0iljRjwuxB1yjq7XkNXc954CbGkNrL@upi`, `next_schedule_date: 2027-01-28T20:04:01+05:30`).
- **Sandbox Evidence — Dedicated Desktop QR Test (`2026-12-29`):**
  - Reused existing plan `nimphy_creator_monthly_inr_19900` (no new plan created).
  - Created separate subscription `nimphy_sub_df2653b37950535e810b5f2f` (`cf_subscription_id: 1491359792706260480`, logical idempotency key `step-030-qr-test-001`, `x-idempotency-key: b9b2ca41-892f-5ded-9ae0-d8ada366492a`), initially `INITIALIZED`.
  - Opened Cashfree Hosted Subscription Checkout (`subscriptionsCheckout` on `http://localhost:3000/`) and selected `UPI → Scan QR` (not `Enter UPI ID`). Checkout rendered the QR code and created `AUTH` payment `11448105_127_1798535769348` (`cf_payment_id: 1491366028196865536`, `cf_order_id: 1491366028379051008`) in `PENDING` state with `channel: qrcode`.
  - **Sandbox Limitation:** Sandbox QR codes cannot be scanned by live bank/UPI apps, and Cashfree's Hosted Checkout QR screen does not provide an in-page "Simulate" button. Per Cashfree's Sandbox Simulate API documentation, the pending QR authorization payment was simulated via `POST https://sandbox.cashfree.com/pg/simulate` (`entity: "SUBS_PAYMENTS"`, `entity_id: "11448105_127_1798535769348"`, `payment_status: "SUCCESS"` → HTTP 200, `simulation_id: sim_114481053O8rEuuaFHglQC0BwZomG09AEeI`).
  - **Server-Side Verification (`GET /pg/subscriptions/nimphy_sub_df2653b37950535e810b5f2f`):** HTTP 200, `subscription_status: ACTIVE`, `authorization_status: ACTIVE`, `payment_group: upi`, `payment_method.upi.channel: qrcode` (`upi_id: test@upi`), `authorization_reference: urZNMRBTHmnQlznZNWQeH3f8WPqWC1@upi`, `next_schedule_date: 2027-01-29T14:48:46+05:30`.
- **Authorization Refund Verification (`authorization_amount_refund: true`):**
  - Both `nimphy_sub_cb82ebc56a8354b1853ded1c` and `nimphy_sub_df2653b37950535e810b5f2f` echo `authorization_amount_refund: true` on their `AUTH` payment (`payment_amount: 1`, `payment_status: SUCCESS`).
  - However, Cashfree's `GET /pg/subscriptions/{id}/payments` and `GET /pg/subscriptions/{id}/payments/{payment_id}` do **not** return a `refund_id` or refund completion status; `GET /pg/subscriptions/{id}/refunds` returns HTTP `404` (`endpoint or method is not valid`), and `GET /pg/orders/{cf_order_id}/refunds` returns HTTP `404` (`order_not_found`). Cashfree's `GET /pg/subscriptions/{id}/refunds/{refund_id}` requires a `refund_id` obtained from the `SUBSCRIPTION_REFUND_STATUS` webhook or the Cashfree Merchant Dashboard. Therefore, **completed refund status is unverified via REST polling alone** and requires webhook delivery (`STEP-033`) or dashboard inspection.
- **Important Qualifications:**
  - The desktop QR was rendered, but it was **not physically scanned using a real bank/UPI app**; the QR-channel authorization was simulated (`POST /pg/simulate`) and must never be described as a real-device scan.
  - The UPI Collect sandbox test (`nimphy_sub_cb82ebc56a8354b1853ded1c`) is historical evidence only, not a recommendation to use Collect in production.
  - `authorization_amount_refund: true` echoed by the provider does **not** prove an actual refund completed; actual refund completion remains unverified.

## STEP-030 Carry-Forward Checklist

_(Residual validation tasks below do not block `STEP-031` research and evaluation.)_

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
