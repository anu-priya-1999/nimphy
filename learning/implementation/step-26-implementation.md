# STEP-026 Implementation Record — Provider Onboarding & Eligibility Gate

**Date:** `2026-12-22`\
**Status:** Research & Decision Gate Complete (External Owner KYC & Provider Confirmations Pending)

---

## 1. What Was Implemented vs. Deferred

### Completed in `STEP-026` (Documentation & Decision Gate Only)

- Audited `STEP-025` baseline (`49b6892`) and confirmed `SubscriptionProviderPort`, `PlanCatalogEntry`, and `FakeSubscriptionProviderAdapter` in `packages/payments/src/subscriptions/`.
- Conducted current (`2026-12-22`) primary-source research on **Cashfree** (domestic UPI AutoPay & international recurring cards), **Razorpay** (domestic UPI AutoPay & international recurring cards), **PayPal India** (Subscriptions REST API), **RBI** (_Digital Payments – E-mandate Framework, 2026_, `Id=13374`, published & effective `2026-04-21`), and **NPCI** (UPI AutoPay).
- Reconciled key findings and blockers:
  1. **Cashfree annual UPI AutoPay & retry policy:** `upi-autopay` Rules page documents `YEAR` interval `1`, whereas `faq` lists UPI frequencies as `daily`, `weekly`, `monthly`, and `ad-hoc` (omitting `yearly`), keeping annual UPI AutoPay `UNKNOWN_NEEDS_CONFIRMATION`. Primary UPI AutoPay developer docs specify `1 + 3` (`4` total attempts, ≥1 hour apart) for eligible temporary customer-side failures and no retries for broken/revoked mandates or regulatory/banking blocks (marketing 9-retry claim unreconciled).
  2. **Conditional international recurring-card evaluation:** Both **Cashfree** (Card SI, separate from IPG 140+ currencies/Pay Native) and **Razorpay** (tokenised Card SI across 100+ currencies, INR settlement) are `CONDITIONALLY_ELIGIBLE` alongside **PayPal Subscriptions** (`CONDITIONALLY_ELIGIBLE` / `UNKNOWN_NEEDS_CONFIRMATION` for India SaaS prod access; `NOT_ELIGIBLE` for `INR`/domestic India; March 28, 2024 fee page requires current written confirmation; RBI Purpose Code requires CA/bank/provider matching).
- Authored [docs/step-026-provider-eligibility-report.md](../../docs/step-026-provider-eligibility-report.md) with structured verdicts, domestic & international comparison tables, RBI participant-responsibility allocation, non-sent outreach drafts, owner onboarding checklist, and `STEP-028`/`STEP-029` architectural implications.

### Explicitly Deferred to Later Steps

- **Owner external actions:** Legal entity choice, PAN/bank/KYC submission, live website policy pages (Pricing, ToS, Privacy, Refund/Cancellation, Contact), and sending Draft A / Draft B outreach emails.
- **`STEP-027`:** Ratifying `OQ-015`–`OQ-017` (pricing, quotas, grace period, cancellation, refund policy) and accepting `ADR-027`.
- **`STEP-028`–`STEP-031`:** Pure recurring-payment/settlement state machines, Migration `009`, hardened provider contracts, and live UPI AutoPay / PayPal Subscriptions adapters.

## 2. Architectural Implications for `STEP-028` and `STEP-029`

```mermaid
flowchart LR
  Domain["@nimphy/domain (Provider-Free)"]
  Port["SubscriptionProviderPort (providerKey, supportedCurrencies)"]
  UPI["India UPI AutoPay Adapter (INR only)"]
  PP["PayPal Subscriptions Adapter (USD/EUR, rejects INR)"]
  MoR["Optional Future MoR Fallback (if PayPal denied)"]

  Port --> Domain
  UPI --> Port
  PP --> Port
  MoR -.-> Port
```

- **Currency & Region Routing:** `SubscriptionProviderPort` already declares `supportedCurrencies: readonly CurrencyCode[]`. India UPI AutoPay adapters must accept only `INR`; PayPal Subscriptions must fail-closed on `INR`.
- **Three-Way State Separation (`STEP-028`):** `subscriptions.status` (mandate/agreement), `recurring_payments.status` (cycle debit + 24h PDN tracking), and `settlement_records.status` (bank payout) remain independent.
- **No Provider IDs in Core Catalogue:** External PSP `plan_id` / `product_id` mappings live in adapter configuration, never in `BASE_PLAN_CATALOG`.
