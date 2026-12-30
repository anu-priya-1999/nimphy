# STEP-031 — International Subscription Provider Disposition & ADR-029 Decision

**Document Status:** Owner Strategic Direction Accepted (`ADR-029` Accepted `2026-12-29`) — **Not Implementation-Complete; Blocked Pending Written Provider Confirmations & External Gate Closure**
**Roadmap Step:** `STEP-031` ([17-implementation-roadmap.md](architecture/17-implementation-roadmap.md))
**Related ADRs & Open Questions:** `ADR-027` (`Proposed`), `ADR-028` (`Accepted`), `ADR-029` (`Accepted` — strategic direction & evaluation sequence only), `OQ-009` (`OPEN`), `OQ-018` (`OPEN`)
**Research & Decision Date:** `2026-12-29`

> **Governance Notice:** On `2026-12-29`, the owner accepted `ADR-029` for the strategic direction (**Direct PSP first, Paddle Merchant of Record fallback**) and evaluation sequence, replacing the original PayPal-first `STEP-031` implementation path. However, **published API documentation does not establish merchant-specific production approval**, **no international provider has yet received merchant-specific approval**, and **no provider adapter implementation is authorized solely by `ADR-029`**. `STEP-031` is **not** implementation-complete, no international provider adapter has been implemented, and all existing uncommitted `STEP-032`/`STEP-033` work remains preserved.

---

## 1. PayPal Subscriptions Eligibility Revalidation

Revalidated against `https://developer.paypal.com/platforms/subscriptions/integrate/` and PayPal's direct merchant Subscriptions documentation (`https://developer.paypal.com/docs/subscriptions/integrate/`):

1. **Partner / Platform Flow vs. Direct First-Party Merchant Flow:**
   - `https://developer.paypal.com/platforms/subscriptions/integrate/` documents PayPal's **multiparty / platform** subscriptions integration, which explicitly states: _"This integration is available to select partners only"_, requires a **Build Notation (BN) code** (`PayPal-Partner-Attribution-Id`) from a PayPal account manager, and uses `PayPal-Auth-Assertion` headers to act on behalf of connected sellers.
   - Direct first-party merchant integration (`https://developer.paypal.com/docs/subscriptions/integrate/`, `/v1/catalogs/products`, `/v1/billing/plans`, `/v1/billing/subscriptions`, PayPal JS SDK) does **not** technically require a BN code when a merchant integrates directly for its own website.
2. **India Individual / Sole Proprietor Production Access:**
   - **INR is unsupported** in PayPal Subscriptions REST API, and PayPal India Business accounts cannot process domestic Indian payments (cross-border exports only).
   - While PayPal India supports Individual / Sole Proprietor Business Accounts (requiring PAN, KYC, linked Indian bank account, RBI Purpose Code, and FIRA), **live production access to recurring / Reference Transactions / Subscriptions API is not guaranteed** for small or newly registered Indian sole proprietorships and frequently faces underwriting restrictions or rejection due to FEMA/RBI scrutiny and chargeback risk on digital/SaaS goods.
3. **Sandbox vs. Production Separation:**
   - **Sandbox access is separately obtainable** via the PayPal Developer Portal and allows creating products, plans, and subscriptions in sandbox. However, sandbox access does **not** grant or prove live production Subscriptions eligibility for an Indian merchant account.
4. **Conclusion:** **PayPal Subscriptions remains blocked pending written approval** from PayPal India confirming live production Subscriptions REST API eligibility (without select-partner/BN-code restriction), supported foreign currencies, current India cross-border fees/FX spreads, and RBI Purpose Code setup. Do **not** confuse PayPal Orders v2 (used in retired `STEP-025` code) with PayPal Subscriptions.

---

## 2. Replacement Candidates — Detailed Comparison

> **Critical Distinction:** Every table cell below separates **published API capability** from **merchant-specific production approval**, which remains unverified until KYC and written underwriting confirmation.

| Criterion                                             | A. Cashfree International Card Subscriptions                                                                                                                        | B. Razorpay International Card Subscriptions                                                                                    | C.1 Paddle Billing (Merchant of Record)                                                                                                                        | C.2 Lemon Squeezy (Merchant of Record)                                                                   |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Overall Eligibility Verdict**                       | `CONDITIONALLY_ELIGIBLE`                                                                                                                                            | `CONDITIONALLY_ELIGIBLE`                                                                                                        | `CONDITIONALLY_ELIGIBLE`                                                                                                                                       | **`NOT_ELIGIBLE` (Disqualified)**                                                                        |
| **Platform / Shutdown Status**                        | Active                                                                                                                                                              | Active                                                                                                                          | Active                                                                                                                                                         | **Shutting down `2027-03-31`**; new sign-ups closed `2026-11-16`; Stripe Managed Payments excludes India |
| **Indian Merchant Eligibility**                       | Yes (KYC + live website + separate International & Subscriptions underwriting)                                                                                      | Yes (KYC + strict live website review + explicit International & recurring card activation)                                     | Yes (accepts Indian sellers without foreign incorporation; AML/KYC + website review)                                                                           | Disqualified (no new sign-ups; no India migration path)                                                  |
| **Individual / Sole Proprietor**                      | Supported (PAN, Aadhaar/OVD, bank proof; trade-name proof for Sole Prop)                                                                                            | Supported (PAN, Aadhaar/OVD, bank proof; trade-name proof for Sole Prop)                                                        | Supported (Individual / Sole Trader with PAN/Passport, address proof, bank/Payoneer)                                                                           | N/A                                                                                                      |
| **International Recurring Cards**                     | Published: Card Standing Instructions (SI) on Visa/Mastercard; Amex via IPG                                                                                         | Published: Tokenised Card SI on Visa, Mastercard, Amex (Diners/Discover via support)                                            | Published: Global cards, PayPal, Apple Pay, Google Pay                                                                                                         | N/A                                                                                                      |
| **Monthly & Annual Billing**                          | Supported in Subscriptions API (`MONTH`, `YEAR`)                                                                                                                    | Supported (`POST /v1/plans` monthly/yearly)                                                                                     | Supported (recurring `Prices` monthly/annual)                                                                                                                  | N/A                                                                                                      |
| **Supported Customer Billing Currencies**             | IPG/Pay Native supports `140+` currencies; **must confirm in writing** whether Subscriptions Card SI supports multi-currency `/pg/plans` vs. INR-charged intl cards | Published: `100+` foreign currencies (e.g., USD, EUR, GBP) in `POST /v1/plans`                                                  | Published: `30+` major presentment currencies (USD, EUR, GBP, etc.)                                                                                            | N/A                                                                                                      |
| **Settlement Currency**                               | `INR` to Indian bank account (with e-FIRS)                                                                                                                          | `INR` to Indian bank account (with FIRS/FIRA)                                                                                   | **`USD`, `EUR`, or `GBP`** via SWIFT wire or Payoneer (no direct INR bank payout; $100 min, monthly payout by 15th)                                            | N/A                                                                                                      |
| **Sandbox Availability**                              | Yes (`sandbox.cashfree.com/pg`; already integrated for UPI AutoPay in `STEP-030`)                                                                                   | Yes (Test Mode; International & recurring card test flows require enablement)                                                   | Yes (separate Sandbox vendor dashboard, API keys, and simulated checkouts/webhooks)                                                                            | N/A                                                                                                      |
| **Production KYC & Underwriting**                     | Full KYC + website policy pages + risk approval for international recurring cards                                                                                   | Full KYC + strict live website policy check + banking partner international underwriting                                        | AML/KYC + product/website compliance review                                                                                                                    | N/A                                                                                                      |
| **Recurring Mandate / Token Auth**                    | Initial 3DS/2FA; subsequent off-session SI per card network rules (3DS/soft-decline retry handling needed)                                                          | Initial 3DS/2FA; subsequent off-session tokenised SI (RBI ₹15k/24h PDN applies to domestic, global rules to intl)               | Managed by Paddle (handles 3DS, SCA, network tokens, smart retries, and dunning)                                                                               | N/A                                                                                                      |
| **Webhook Lifecycle**                                 | `SUBSCRIPTION_*` events; `x-webhook-signature` HMAC-SHA256 on raw body (already implemented in `STEP-033` for Cashfree)                                             | `subscription.authenticated`, `.activated`, `.charged`, `.pending`, `.halted`, `.cancelled`; `X-Razorpay-Signature` HMAC-SHA256 | `transaction.completed`, `subscription.*`, `adjustment.created/updated` (refunds/disputes); `Paddle-Signature` HMAC-SHA256                                     | N/A                                                                                                      |
| **Refunds & Disputes**                                | Merchant API/dashboard refunds (`SUBSCRIPTION_REFUND_STATUS`); merchant bears chargebacks (3-day representment)                                                     | Merchant Refunds API; merchant bears chargebacks & representment evidence                                                       | Paddle handles customer refunds & is legal party to chargebacks (deducts disputed amount + fee from vendor balance; `<0.65%` ratio monitored)                  | N/A                                                                                                      |
| **Fees & FX Costs**                                   | ~`2.95%–2.99%` + `18%` GST + FX conversion spread (exact rate per merchant agreement)                                                                               | ~`3.0%` + `18%` GST + FX conversion spread (exact rate per merchant agreement)                                                  | **`5% + $0.50`** per transaction + currency conversion margin (~1.5%–3%) + bank SWIFT/Payoneer FX on USD→INR                                                   | N/A                                                                                                      |
| **Tax & Seller-of-Record**                            | **Nimphy is Seller of Record**; Nimphy responsible for Indian GST export LUT + any foreign VAT/GST/sales tax thresholds                                             | **Nimphy is Seller of Record**; Nimphy responsible for Indian GST export LUT + any foreign VAT/GST/sales tax thresholds         | **Paddle is Seller of Record**; Paddle calculates, collects, and remits global VAT/GST/sales tax                                                               | N/A                                                                                                      |
| **API Compatibility with `SubscriptionProviderPort`** | **High** — shares `apps/web/lib/payments/cashfree/` pattern (`createSubscriptionSession`, `getSubscriptionStatus`, `cancelSubscription`, `x-webhook-signature`)     | **High** — clean mapping (`POST /v1/plans`, `POST /v1/subscriptions` `short_url`, `GET`, `cancel`, `X-Razorpay-Signature`)      | **Medium-High** — maps to `SubscriptionProviderPort`, but `settlement_records` & `PlanCatalog` must accommodate MoR tax-exclusive totals & monthly USD payouts | N/A                                                                                                      |

---

## 3. Owner Decision (`2026-12-29`) & `ADR-029` Summary

See **`ADR-029`** (`Accepted` `2026-12-29`) in [18-architecture-decision-records.md](architecture/18-architecture-decision-records.md):

- **Strategic Direction:** **Direct PSP first, Paddle Merchant of Record fallback.** The original PayPal-first `STEP-031` implementation path is formally replaced by `ADR-029`'s international-provider evaluation strategy.
- **Provider Evaluation Priority:**
  1. **Cashfree International** — first evaluation priority (not a confirmed final selection).
  2. **Razorpay International** — investigate in parallel.
  3. **Paddle Billing (MoR)** — designated fallback if direct PSPs decline or are commercially unsuitable.
  4. **PayPal Subscriptions** — optional future provider only if written production approval is obtained.
  5. **Lemon Squeezy** — permanently disqualified (`2026-11-16` sign-up closure, `2027-03-31` shutdown, Stripe Managed Payments excludes India).
- **Important Non-Authorization Guardrail:** `STEP-031` must **not** be marked implementation-complete. No international provider has yet received merchant-specific production approval, and **no provider adapter implementation is authorized solely by this strategic decision**.

---

## 4. Remaining Gates Before `STEP-031` Adapter Implementation

All of the following gates remain **open** and must be resolved before any international provider adapter is authorized or implemented:

1. **Written Cashfree International confirmation:** Explicit confirmation of International Card SI support, underwriting, and production activation for Nimphy.
2. **Written Razorpay International confirmation:** Explicit confirmation of International recurring-card subscription support, underwriting, and production activation for Nimphy.
3. **Cashfree/Razorpay supported billing currencies:** Written confirmation of supported customer billing currencies (e.g., USD, EUR, GBP) in recurring subscription plans.
4. **Subscription Card SI versus ordinary international gateway distinctions:** Written clarification on Cashfree Subscriptions Card SI (`/pg/plans` + `/pg/subscriptions`) versus ordinary International Payment Gateway (IPG / Pay Native) one-time flows (`140+` currencies).
5. **Indian merchant eligibility:** Written confirmation of Individual / Sole Proprietor SaaS eligibility and live website compliance requirements.
6. **Settlement and FX terms:** Written confirmation of INR settlement timelines, e-FIRS/FIRA issuance, and FX conversion mechanics.
7. **Pricing and fees:** Written confirmation of contracted MDR, platform/recurring fees, GST on fees, and FX conversion spreads.
8. **GST, LUT and foreign tax treatment:** CA/tax confirmation (`OQ-009`) on Indian GST export LUT, e-FIRS/FIRA compliance, and foreign VAT/GST/sales-tax nexus obligations under a Direct PSP vs. MoR model.
9. **Paddle eligibility and payout confirmation:** Written confirmation of Indian Individual / Sole Proprietor seller eligibility, payout availability/thresholds, billing currencies, fees/FX, and Seller-of-Record tax responsibilities for the designated MoR fallback.

---

## 5. Provider Confirmation Action Plan (Manual Owner Execution)

> **Execution Constraint:** Do **not** send outreach or submit merchant applications automatically. The checklists below are for manual owner execution and written record-keeping under `OQ-018`.

### 5.1 Cashfree International Confirmation Checklist (Priority 1)

- [ ] **International Card SI through Subscriptions API:** Obtain written confirmation that `POST /pg/plans` and `/pg/subscriptions` support international recurring Card Standing Instructions (SI) for Visa/Mastercard (and confirm Amex status), distinct from ordinary IPG / Pay Native one-time payments.
- [ ] **Supported billing currencies:** Confirm in writing whether Subscriptions Card SI supports multi-currency customer billing (USD, EUR, GBP) or requires INR-charged international cards.
- [ ] **INR settlement:** Confirm INR settlement cycle to Nimphy's Indian bank account, RBI Purpose Code requirements, and automated e-FIRS issuance.
- [ ] **Individual/Sole Proprietor SaaS approval:** Confirm underwriting eligibility for an India-based Individual / Sole Proprietor SaaS offering financial-analysis subscriptions (including required website policy pages).
- [ ] **Fees, FX and production activation:** Obtain written schedule of international recurring card MDR, FX spread, GST on fees, and exact steps/timeline for live production activation.

### 5.2 Razorpay International Confirmation Checklist (Parallel Evaluation)

- [ ] **International recurring-card subscriptions:** Obtain written confirmation that Razorpay Subscriptions (`POST /v1/plans`, `POST /v1/subscriptions`) supports international recurring cards (Visa, Mastercard, Amex) for SaaS billing.
- [ ] **Supported billing currencies:** Confirm supported foreign billing currencies (e.g., USD, EUR, GBP) on live Subscriptions plans for Nimphy's merchant category.
- [ ] **Individual/Sole Proprietor SaaS approval:** Confirm KYC, live website compliance review, and underwriting eligibility for an Individual / Sole Proprietor SaaS.
- [ ] **Recurring-card activation:** Confirm separate activation requirements for both International Payments and recurring card SI / tokenisation in production.
- [ ] **Settlement, fees and FX:** Obtain written confirmation of INR settlement timelines, FIRS/FIRA issuance, contracted international MDR, GST on fees, and FX conversion spread.

### 5.3 Paddle Billing Confirmation Checklist (Designated MoR Fallback)

- [ ] **Indian Individual/Sole Proprietor seller eligibility:** Obtain written confirmation that Paddle Billing accepts Nimphy as an India-based Individual / Sole Proprietor SaaS seller without foreign incorporation, and confirm required KYC/website compliance items.
- [ ] **Payout availability and thresholds:** Confirm available payout rails for India (SWIFT wire vs. Payoneer), payout currency options (`USD`, `EUR`, `GBP`), minimum payout threshold (e.g., `$100`), and monthly payout schedule.
- [ ] **Subscription billing currencies:** Confirm supported customer presentment/billing currencies for monthly and annual SaaS plans.
- [ ] **Fees, FX and tax responsibilities:** Confirm exact transaction fees (`5% + $0.50` or current schedule), currency conversion margin, chargeback handling terms, and Paddle's Seller-of-Record global VAT/GST/sales-tax remittance scope (plus any remaining Indian GST export LUT / income reporting obligations for Nimphy).
