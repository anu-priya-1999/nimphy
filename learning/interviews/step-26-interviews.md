# STEP-026 Senior Engineering Interview Preparation — Payment Eligibility, UPI AutoPay & Cross-Border Architecture

**Step:** `STEP-026` — External Payment Provider Onboarding & Eligibility Gate (`2026-12-22`)

---

### Topic 1: Why Public API Documentation ≠ Production Eligibility

- **Question:** You verified that Razorpay, Cashfree, and PayPal all have REST APIs for subscriptions and work in Sandbox. Why can't we mark them `ELIGIBLE_CONFIRMED` and start coding `STEP-030`/`STEP-031`?
- **Strong Answer:** Sandbox credentials test API syntax, not merchant underwriting. Razorpay does **not** enable UPI AutoPay by default—it requires KYC, live website policy review (Pricing, ToS, Privacy, Refund/Cancellation, Contact), and explicit feature enablement. Cashfree has a documented discrepancy between generic `YEAR` plans and UPI AutoPay's `Daily/Weekly/Monthly/Ad-hoc` table. PayPal India restricts domestic INR, and partner subscription flows require select-partner/BN-code approval. Writing production adapters before confirming eligibility risks building against an unapprovable rail.
- **Follow-up:** How does `SubscriptionProviderPort` protect Nimphy if PayPal denies Subscriptions REST API access?
  - _Answer:_ Because `SubscriptionProviderPort` abstracts `providerKey` and `supportedCurrencies` away from `@nimphy/domain` and `BASE_PLAN_CATALOG`, we can swap in a Merchant of Record (e.g., Paddle/Lemon Squeezy) via a new adapter without touching domain entitlements or product pillars.

### Topic 2: RBI E-Mandate Framework (2026) & SaaS Thresholds

- **Question:** A teammate suggests pricing Nimphy's annual Publisher plan at ₹25,000 and assuming UPI AutoPay will auto-debit it silently because "RBI raised the UPI AutoPay limit to ₹1,00,000." Is that correct?
- **Strong Answer:** No. Under RBI's _Digital Payments – E-mandate Framework, 2026_ (`Id=13374`, published & effective `2026-04-21`, repealing/consolidating 2019–2024 e-mandate circulars), the **₹1,00,000** no-AFA limit applies **only** to Mutual Funds, Insurance Premiums, and Credit Card bill payments. Ordinary SaaS subscriptions like Nimphy are governed by the **₹15,000** general threshold. Any debit above ₹15,000 requires fresh Additional Factor of Authentication (AFA / UPI PIN) for that cycle, plus the issuer's mandatory **≥24-hour Pre-Debit Notification**.

### Topic 3: Cashfree Annual UPI AutoPay & Retry Discrepancies

- **Question:** Cashfree's `upi-autopay` Rules page lists `YEAR` with interval `1`. Why did `STEP-026` still classify Cashfree annual UPI AutoPay as `UNKNOWN_NEEDS_CONFIRMATION`?
- **Strong Answer:** Cashfree's Subscriptions documentation contains a direct internal discrepancy: the UPI AutoPay Rules page (`upi-autopay`) documents `YEAR` interval `1`, whereas Cashfree's Subscription FAQ (`faq`) lists UPI frequencies as only `daily`, `weekly`, `monthly`, and `ad-hoc` (omitting `yearly`). Generic periodic plan support does not prove yearly UPI mandates can be registered and processed for Nimphy's merchant account. Similarly, Cashfree's UPI AutoPay developer docs specify `1 + 3` (`4` total attempts, ≥1 hour apart) for eligible temporary customer-side debit failures and no retries for broken/revoked mandates or regulatory/banking blocks, whereas marketing pages claim up to 9 retries without reconciliation. Conflicting public docs must be resolved in writing before committing architecture or `STEP-027` grace-period policies.

### Topic 4: Customer-Initiated Mandate Revocation & Three-Way State Separation

- **Question:** Suppose a customer revokes their UPI AutoPay mandate inside Google Pay, and a webhook arrives 10 minutes later—while another customer's renewal debit succeeds at the PSP but hasn't settled to Nimphy's bank account yet. How should Nimphy model these?
- **Strong Answer:** By keeping three state machines strictly independent:
  1. `subscriptions.status` (billing agreement: moves to `SUSPENDED_OR_REVOKED` on external UPI-app revocation).
  2. `recurring_payments.status` (cycle charge: `SUCCESSFUL` grants/extends entitlement immediately per policy).
  3. `settlement_records.status` (bank payout: tracks T+1/T+N payout to Nimphy's Indian bank account, **never** gating customer access).

### Topic 5: International Recurring Options & PayPal India Constraints

- **Question:** Why can't Nimphy use PayPal for Indian subscribers, and is PayPal the only international recurring option?
- **Strong Answer:** PayPal India discontinued domestic INR payment processing, and the PayPal Subscriptions REST API explicitly does **not** support `INR`. PayPal India accounts only process cross-border export receipts (requiring a CA/bank/provider-matched RBI Purpose Code and generating digital FIRAs; published March 28, 2024 fee components require current written confirmation). However, PayPal is **not** the only international candidate: both **Cashfree** (Card SI on international Visa/Mastercard, distinct from IPG 140+ currencies) and **Razorpay** (tokenised international cards across 100+ currencies, INR settlement) are `CONDITIONALLY_ELIGIBLE` and should be evaluated in parallel rather than assuming PayPal is the sole international provider.
