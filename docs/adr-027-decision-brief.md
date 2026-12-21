# ADR-027 Decision Brief: Subscription Billing, Commercial Model, Provider Research & Legacy Transition

> **2026-12-21 Owner Decision Notice (`ADR-028` Accepted):** On **2026-12-21**, the repository owner resolved the commercial-model direction in favour of a **subscription-only** model with **exactly three plans** (`Free`, `Creator`, `Publisher`; monthly and annual billing for paid plans) and **explicitly prohibited** one-time purchases, per-dossier payments, and pay-per-export products. Accordingly, the 2026-12-20 "coexistence" option (`OQ-017` Option A) in this brief is **superseded**; `STEP-025` target scope is revised to **Subscription-First Commercial Foundation**, and legacy PayPal Orders v2 code is retained solely for reconciliation/retirement in `STEP-029` and `STEP-038`. The provider, regulatory, and policy research below (`OQ-015`, `OQ-016`, `OQ-018`) remains the reference brief for `STEP-026` and `STEP-027`.

**Document Status:** Decision Brief for Owner Review (Prepared **2026-12-20**, superseded on commercial coexistence by `ADR-028` on **2026-12-21**; **NO** commercial pricing, plan limits, or provider selection is approved by this document)

**Target ADR:** [ADR-027 (`Proposed`)](architecture/18-architecture-decision-records.md#adr-027-subscription-only-commercial-model-multi-provider-recurring-billing-and-step-025-transition-proposed)

**Governing Product Direction:** [Product Strategy](product-strategy.md) & [Product Roadmap](product-roadmap.md) (2026-12-21)

**Implementation Baseline:** `STEP-001`–`STEP-024` implemented ([Living Design Document](DESIGN.md)); `STEP-025` target revised to Subscription-First Commercial Foundation

---

## Executive Summary

On **2026-12-15**, `ADR-027` (`Proposed`) introduced a recurring subscription roadmap (`STEP-026`–`STEP-039`) framed around a **subscription-only** commercial cutover that would retire customer-facing one-time dossier checkout in `STEP-038`. On **2026-12-20**, the repository owner approved a six-pillar product vision (`DISCOVER → VALIDATE → CALCULATE → CREATE → PRODUCE → OPTIMISE`) with a cross-cutting **Commercial & Monetisation Layer** where **one-time purchases and subscriptions must coexist**.

This decision brief resolves the factual, regulatory, commercial, and architectural analysis needed for the owner to decide `OQ-015`, `OQ-016`, `OQ-017`, and `OQ-018` without repeating primary research. **All recommendations remain proposals awaiting explicit owner sign-off; `ADR-027` remains `Proposed`.**

---

## 1. Current Source-of-Truth & Engineering Sequence Audit

### 1.1 Existing Decisions vs. Outstanding Questions

| Identifier           | Scope & Current Repository Status                                                                                                                                                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADR-018` / `OQ-007` | **Accepted / Closed (2026-12-13)** for historical one-time `dossier_export` purchases: per-case entitlement, `settleCapture`-only grant, revoke on refund/reversal/case deletion.                                                                   |
| `ADR-027`            | **Proposed (2026-12-15)**, with **Reconciliation Note (2026-12-20)**: multi-provider recurring billing + `STEP-025` utility extraction; requires owner reconciliation of its "subscription-only" framing with the 2026-12-20 coexistence mandate.   |
| `OQ-015`             | **OPEN** — Subscription plans, pricing, free vs. paid tier, trial availability, and usage limits/quotas (`doc 02 §8`).                                                                                                                              |
| `OQ-016`             | **OPEN** — Subscription lifecycle policies: billing-period boundary timezone, renewal retry schedule, grace-period duration, cancellation timing, upgrade/downgrade proration, refund policy, and account-deletion interaction (`doc 02 §8`).       |
| `OQ-017`             | **OPEN** — Historical one-time purchaser treatment and coexistence reconciliation between `ADR-027` / `STEP-038` one-time checkout retirement and the 2026-12-20 coexistence direction (`doc 02 §8`).                                               |
| `OQ-018`             | **OPEN** — Provider onboarding & eligibility (`STEP-026` external gate): India UPI AutoPay PSP selection (Cashfree vs. Razorpay) and International PayPal Subscriptions API approval for an India-based individual-operated business (`doc 02 §8`). |
| Related OPEN items   | `OQ-002` (primary buyer persona), `OQ-005` (MVP marketplaces/formats), `OQ-006` (official Rule Pack sourcing), `OQ-008` (concierge gate), `OQ-009` (tax/VAT/GST), `OQ-011` (legal data retention), `ADR-017` (production AI provider).              |

### 1.2 Verified Engineering Sequence (`STEP-025`–`STEP-043`)

Not every item in `STEP-026`–`STEP-043` is subscription application code:

- **`STEP-025` (Implemented, 2026-12-15 / Verified 2026-12-19):** PayPal Orders v2 one-time foundation (`PayPalPort`, `PayPalSandboxAdapter`, `FakePayPalAdapter`, `PgOrderRepository`, `EP-015`/`EP-016`/`EP-017`, `DossierCheckoutPanel`) over Migration `007_payments_schema.sql`. Preserved intact.
- **`STEP-026` (External Gate — Not Application Code):** Merchant KYC, onboarding, and live API eligibility confirmation for India UPI AutoPay and International PayPal Subscriptions.
- **`STEP-027` (Policy Gate — Not Application Code):** Owner ratification of `OQ-015`–`OQ-017` and `ADR-027`.
- **`STEP-028`–`STEP-037` (Subscription Implementation):** Pure subscription/payment/settlement state machines + Migration `008` (`STEP-028`), provider-neutral extraction & `SubscriptionProviderPort` (`STEP-029`), India UPI AutoPay adapter (`STEP-030`), conditional PayPal Subscriptions adapter (`STEP-031`), checkout UX (`STEP-032`), recurring webhooks (`STEP-033`), renewals/retries/grace (`STEP-034`), entitlement gating (`STEP-035`), cancellations/plan changes/refunds (`STEP-036`), settlement reconciliation (`STEP-037`).
- **`STEP-038` (Requires `OQ-017` Reconciliation):** Currently drafted as "Retirement of old one-time checkout UX." Must be reconciled with the 2026-12-20 coexistence requirement before execution.
- **`STEP-039` (Verification):** Sandbox E2E & failure-recovery readiness tests.
- **`STEP-040`–`STEP-043` (Technical Foundation & Launch Gates — Not Subscription-Only):** Two-phase deletion & ledger (`STEP-040`), security/privacy hardening (`STEP-041`), observability/backups/restore drill (`STEP-042`), release readiness (`STEP-043`).

---

## 2. Commercial Model Decisions (`OQ-015`, `OQ-016`, `OQ-017`)

### 2.1 Product Packaging Comparison

| Packaging Model                                             | Fit Against Nimphy's Six Pillars                                                                                                                                                    | Advantages                                                                                                                                     | Disadvantages                                                                                                             |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **1. Free plan + paid subscriptions**                       | Fits `CALCULATE` free preview (`EP-013`, `OQ-004`) + ongoing workspace across `DISCOVER`–`OPTIMISE`.                                                                                | Low friction; clear recurring revenue; matches SaaS norms.                                                                                     | Excludes sporadic authors who only publish 1 book/year and dislike recurring fees.                                        |
| **2. Subscription-only access (no free tier, no one-time)** | Weak for `CALCULATE` where users test viability once before committing.                                                                                                             | Simplest billing logic.                                                                                                                        | High upfront friction; contradicts `OQ-004` (free preview) and 2026-12-20 coexistence mandate.                            |
| **3. Capability-based / per-pillar plans**                  | Maps separate plans to `DISCOVER`, `VALIDATE`, `CALCULATE`, `CREATE`, `PRODUCE`, `OPTIMISE`.                                                                                        | Granular monetization for specialists.                                                                                                         | **Severe premature complexity**: forces users into confusing matrix decisions and fragments the connected platform value. |
| **4. One-time purchases + subscriptions (coexisting)**      | `CALCULATE` (per-case dossier export) & `PRODUCE` (per-book production pack) fit one-time; continuous workspaces (`CREATE`, `OPTIMISE`, multi-title `CALCULATE`) fit subscriptions. | Serves both 1-book authors and active publishers; honours `STEP-025` and 2026-12-20 direction; captures sporadic buyers without forcing churn. | Requires unified entitlement model supporting multiple grant sources (`OQ-017`).                                          |
| **5. Hybrid plans + optional paid add-ons**                 | Base subscription/one-time + add-ons (e.g., extra AI capacity, team seats, concierge review).                                                                                       | Expands ARPU for power users (`PER-2`, `PER-3`) without bloating base tier.                                                                    | Premature before validating core willingness to pay (`OQ-002`).                                                           |

### 2.2 Capability Mapping Across the Six Pillars

Each pillar does **not** require a separate subscription. A single unified membership plus targeted one-time/add-on options maps cleanly:

- **Free Tier (Acquisition & Trust):** Anonymous non-persistent `CALCULATE` trial (`OQ-010`), persistent case creation/preview (`EP-013`, `OQ-004`: executive summary, headline metrics, break-even, missing-evidence warnings, disclaimers), and basic `DISCOVER` concept capture (future).
- **Subscription-Based (Ongoing / Multi-Title Workflows):** Unlimited or high-allowance `CALCULATE` full dossiers & AI memos across cases, `VALIDATE` comparable ledgers, `CREATE` blueprint/drafting workspace, `OPTIMISE` portfolio tracking.
- **One-Time Purchase (Episodic / Single-Deliverable Workflows):** Single-title `CALCULATE` Business Case Dossier Export (`STEP-025` / `ADR-018`) for authors evaluating one book without wanting a monthly commitment; future `PRODUCE` single-book EPUB/print export pack.
- **Usage-Based / Fair-Use Bounded (Cost-Protected Resources):** Heavy LLM synthesis/drafting (`@nimphy/ai`) and large artifact rendering/storage (`@nimphy/documents` + S3) — governed by **fair-use caps**, not a complex credit economy.
- **Optional Future Add-Ons (Deferred until Validated):** Multi-seat publisher/imprint collaboration (`PER-2`), concierge manual dossier review (`OQ-008`), or high-volume AI packs.

### 2.3 Subscription Structure Evaluation

- **Billing Intervals:** **Monthly and Annual** (owner-confirmed direction). Annual billing reduces churn and amortizes payment gateway overhead, while monthly lowers entry friction.
- **Account Types:** **Individual accounts only at MVP.** Publisher/team/agency multi-user accounts remain explicitly excluded in `doc 02 §6` until `PER-2` demand is validated.
- **Trials vs. Free Preview:** Nimphy already has an approved freemium split (`OQ-004` / `EP-013`) where users can calculate and preview dossiers for free without AI cost exposure. **Recommendation:** Rely on the permanent Free Preview instead of a time-limited card-upfront trial at launch, avoiding trial-abuse and UPI AutoPay ₹1/mandate-cancellation friction.
- **Upgrades & Downgrades:** At MVP, support **one paid individual tier** (Monthly vs. Annual). Switching Monthly → Annual or Annual → Monthly can take effect at **next cycle renewal** (avoiding complex mid-cycle proration math in `v1`).
- **Suspension, Cancellation & Expiry:** Default recommendation: **cancel at period end** (`CANCELLED_AT_PERIOD_END`) so paid access continues through the paid window, then transitions to `EXPIRED`. Immediate revocation (`SUSPENDED_OR_REVOKED`) applies only on verified refund, chargeback/reversal, or account deletion.

**Recommended Initial Commercial Model:**

1. **Free Tier:** Anonymous calculation + signed-in `CALCULATE` Free Preview (`EP-013`).
2. **One-Time Purchase (Preserved & Coexisting):** Per-case `CALCULATE` Dossier Export (`STEP-025`, `ADR-018`) for episodic single-book buyers.
3. **One Paid Individual Subscription ("Nimphy Pro" or equivalent — Monthly & Annual):** Unlocks full `CALCULATE` dossiers, AI memos, and future multi-pillar capabilities across all user-owned cases under fair-use limits.

### 2.4 Pricing Research & Validation Gaps

#### A. Comparable Publishing SaaS Benchmarks (Published Prices, Accessed 2026-12-20)

| Product              | Category / Pillar Analogue                   | Pricing Model                       | Published Price (USD)                                                                            | Free Tier / Trial                         |
| -------------------- | -------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| **Publisher Rocket** | `VALIDATE` (KDP keyword/category research)   | One-time lifetime                   | **$199** one-time                                                                                | No free tier; 30-day money-back guarantee |
| **Vellum**           | `PRODUCE` (Mac book formatting)              | One-time per tier                   | **$199.99** (Ebooks) / **$249.99** (Press)                                                       | Free preview; pay to export               |
| **Atticus**          | `CREATE` + `PRODUCE` (writing & formatting)  | One-time lifetime                   | **$147** one-time                                                                                | 30-day money-back guarantee               |
| **Scrivener**        | `CREATE` (manuscript drafting)               | One-time per OS                     | **$59.99** (macOS/Win) / **$95** bundle                                                          | 30-day usage-based trial                  |
| **Book Bolt**        | `VALIDATE` + `PRODUCE` (low-content KDP)     | Monthly / Annual sub                | **$23.99/mo** ($19.99/mo annual) Pro; **$35.99/mo** ($29.99/mo annual) Premium                   | 3-day free trial                          |
| **Dabble**           | `CREATE` (cloud plotting & drafting)         | Monthly / Annual / Lifetime         | **$19/mo** ($15/mo annual) Writer; **$29/mo** ($23/mo annual) Author; **$699** lifetime          | 14-day free trial (no card)               |
| **Sudowrite**        | `CREATE` (AI fiction writing)                | Credit-based Monthly / Annual       | **$19/mo** ($10/mo annual) Hobby; **$29/mo** ($22/mo annual) Pro; **$59/mo** ($44/mo annual) Max | Free trial (no card)                      |
| **Plottr**           | `CREATE` (visual outlining)                  | Annual / Lifetime (Pro has Monthly) | **$60/yr** ($150 lifetime) Base; **$9.99/mo** or **$99/yr** ($599 lifetime) Pro                  | 30-day free trial                         |
| **Reedsy Studio**    | `CREATE` + `PRODUCE` (writing & typesetting) | Free core + paid add-ons            | **Free** core; **$4.99–$7.99/mo** (~$52.99/yr) Essential add-ons                                 | Permanent free core                       |

#### B. Market Observations

- **Strong preference for one-time or hybrid models among indie authors:** Many established author tools (Vellum, Atticus, Scrivener, Publisher Rocket) succeed with one-time pricing because authors publish episodically. Cloud/AI-heavy tools (Sudowrite, Dabble, Book Bolt) use subscriptions ($10–$39/mo) to cover ongoing server and LLM token costs.
- **Vellum's "Free Preview, Pay to Export" pattern** directly validates Nimphy's `OQ-004` / `EP-013` architecture.
- **India purchasing-power parity (PPP):** USD $19–$29/mo (~₹1,600–₹2,450/mo) is steep for individual Indian self-publishers; localized INR pricing will likely need separate PPP calibration.

#### C. Pricing Models & Trade-Offs (Not Final Prices)

- **Model 1 — Low-friction Subscription + Higher One-Time Anchor:** e.g., Monthly subscription priced below a single one-time dossier purchase so multi-title users naturally prefer subscribing, while single-book authors can still buy once. _Trade-off:_ Risk of subscribe-export-cancel ("hit and run") behaviour unless annual discounts or ongoing value (`CREATE`/`OPTIMISE`) encourage retention.
- **Model 2 — Value-Anchored One-Time + Moderate Subscription:** One-time purchase covers a single case; subscription targets repeat publishers/consultants (`PER-2`, `PER-3`). _Trade-off:_ Requires clear differentiation of ongoing value.

#### D. Assumptions Requiring Customer Validation (`OQ-002`, `OQ-015`)

- **Do NOT invent WTP, conversion rates, or revenue forecasts.** The following must be validated via user interviews or concierge tests (`OQ-008`):
  1. Primary buyer persona (`PER-1` indie author vs. `PER-2` small imprint vs. `PER-3` consultant).
  2. Willingness to pay in USD (international) vs. INR (India) for `CALCULATE` alone vs. multi-pillar vision.
  3. Whether episodic authors strongly prefer one-time dossier purchases over monthly subscriptions.
  4. Acceptable monthly AI memo / dossier export fair-use ceilings.

### 2.5 Usage Limits and Metering

Distinguish **Product Entitlements** (whether a user has permission to access a capability) from **Resource Consumption** (protecting Nimphy's infrastructure and LLM budget `P-08`).

| Operation                                          | Metering / Limit Recommendation                                                                                                            | Rationale                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| **AI-assisted operations (`@nimphy/ai`)**          | **Hard daily/monthly fair-use cap** (server-configurable, e.g., N memos/month per subscriber; 1–3 regenerations per paid one-time case).   | Directly incurs variable LLM token cost (`P-08`, `RISK-017`).           |
| **Research / `VALIDATE` operations (future)**      | **Rate-limited + fair-use cap** if backed by paid APIs/LLMs; **no artificial limit** on manual evidence entry.                             | Prevents scraping abuse and API cost spikes.                            |
| **Financial calculations (`@nimphy/calc-engine`)** | **No artificial limits** (standard API rate-limiting only).                                                                                | Pure deterministic CPU math (`P-01`), negligible marginal cost.         |
| **Dossier & PDF generation / exports**             | **Entitlement-gated** (`EP-018`/`EP-019`); **no artificial export count cap** on already-purchased/entitled runs (rate-limited for abuse). | Users should be able to re-download their own entitled dossiers freely. |
| **Storage (cases & PDFs)**                         | **Soft fair-use ceiling** (e.g., max active cases or total artifact size per account), not billed per-MB.                                  | Prevents unbounded S3/DB abuse without UX friction.                     |

**Recommendation on Credits:** **Do NOT build a credit/token currency system at MVP.** Credit systems add schema, UI, refund-reversal, and user-confusion overhead without demonstrated commercial need. Simple boolean entitlements + server-side fair-use rate/quota counters suffice.

---

## 3. Payment Provider Research (`OQ-018`)

> **Critical Governance Rule:** Public API documentation does **not** confirm merchant onboarding or live production eligibility for Nimphy's specific India-based individual-operated business. Existing PayPal Orders v2 Sandbox credentials (`STEP-025`) do **not** establish eligibility for PayPal Subscriptions. All provider choices remain conditional on `STEP-026` verification.

### 3.1 International Subscriptions — PayPal

- **APIs & Lifecycle:**
  - Catalog Products (`POST /v1/catalogs/products`) → Billing Plans (`POST /v1/billing/plans` with `REGULAR` and optional `TRIAL` billing cycles, `payment_preferences` for auto-bill and `payment_failure_threshold`) → Subscriptions (`POST /v1/billing/subscriptions`).
  - Approval occurs on PayPal's hosted flow or JS SDK (`&vault=true`); activation fires `BILLING.SUBSCRIPTION.ACTIVATED`.
  - Recurring cycle transactions are queryable via `GET /v1/billing/subscriptions/{id}/transactions` (returning capture/sale IDs).
- **Webhooks & Signature Verification:**
  - Key events: `BILLING.SUBSCRIPTION.CREATED`, `.ACTIVATED`, `.UPDATED`, `.EXPIRED`, `.CANCELLED`, `.SUSPENDED`, `.PAYMENT.FAILED`, plus `PAYMENT.SALE.COMPLETED` / `PAYMENT.SALE.REFUNDED` (or `PAYMENT.CAPTURE.REFUNDED` in modern REST contexts).
  - Signature verification via `POST /v1/notifications/verify-webhook-signature` (returning `verification_status: "SUCCESS" | "FAILURE"`) or local CRC32 + cert verification (`PAYPAL-TRANSMISSION-*` headers).
- **Refunds & Disputes:**
  - Refunds target the cycle's **capture/sale ID** (`POST /v2/payments/captures/{capture-id}/refund`), **not** the `I-...` subscription ID.
  - Disputes/chargebacks are managed via Disputes API (`/v1/customer/disputes/{id}`).
- **Idempotency & Recovery:**
  - Outbound `PayPal-Request-Id` header prevents duplicate resource creation on network retries.
  - Inbound webhook `id` deduplication + `GET /v1/billing/subscriptions/{id}` read-only reconciliation recovers missed/out-of-order webhooks.
- **Sandbox vs. Production Differences:**
  - Sandbox (`api-m.sandbox.paypal.com`) uses simulated accounts and compressed billing cycle intervals for testing; Live (`api-m.paypal.com`) enforces real calendar cycles, real underwriting, and live merchant capability flags.
- **India-Based Individual-Operated Business Restrictions:**
  - **Business Account Mandatory:** Personal accounts cannot receive commercial/freelance/SaaS income; requires PayPal India Business account with PAN, bank verification, and KYC.
  - **INR Not Supported:** PayPal Subscriptions API does **not** support INR; PayPal India only processes **cross-border exports** in foreign currencies (USD, EUR, GBP, etc.), auto-swept to INR.
  - **Export Compliance:** Requires **RBI Purpose Code** (e.g., `P0802` / `P0803` / `P1007` — requires CA confirmation) and **Weekly/Monthly Digital FIRA** (Foreign Inward Remittance Advice) for GST/Income Tax proof.
  - **Eligibility Risk:** PayPal India may require specific Subscriptions/Reference Transaction underwriting approval or partner/BN-code configuration. If unapproved, international subscription sales must defer or use a Merchant of Record (e.g., Paddle/Lemon Squeezy) via a separate ADR.

### 3.2 India Subscriptions — UPI AutoPay (Cashfree vs. Razorpay)

| Criterion                            | Cashfree (Subscriptions / UPI AutoPay)                                                                                                                                                                                                    | Razorpay (Subscriptions / UPI AutoPay)                                                                                                                                       |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **UPI AutoPay Support**              | Yes (INR only); Periodic (weekly, monthly, yearly) and On-Demand.                                                                                                                                                                         | Yes (INR only); daily, weekly, monthly, quarterly, yearly.                                                                                                                   |
| **Subscription / Mandate APIs**      | Plans + Subscriptions API (`/pg/subscriptions`), Hosted Checkout & Seamless/API modes.                                                                                                                                                    | Plans (`POST /plans`) + Subscriptions (`POST /subscriptions`) + Standard Checkout SDK.                                                                                       |
| **Mandate Creation & Auth**          | Customer authorizes via UPI PIN in UPI app (collect/intent). Dynamic QR for mandate auth requires explicit PSP confirmation.                                                                                                              | Customer authorizes via UPI PIN (intent/collect) or **Dynamic QR** on Standard Checkout (`qr_code.*` webhooks).                                                              |
| **Mandate Status Management**        | `ACTIVE`, `ON_HOLD`, `COMPLETED`, `CANCELLED` via `SUBSCRIPTION_STATUS_CHANGED`. Customer UPI app pause/revoke relayed via webhook.                                                                                                       | `created`, `authenticated`, `active`, `pending`, `halted`, `paused`, `cancelled`. Customer-paused UPI mandates can only be resumed by customer; cancelled cannot restart.    |
| **Recurring Debit & Pre-Debit**      | Automated scheduling; emits `SUBSCRIPTION_PAYMENT_NOTIFICATION_INITIATED` for RBI pre-debit notice.                                                                                                                                       | Automated scheduling; dispatches RBI-compliant pre-debit notification ~24h prior to debit.                                                                                   |
| **Failed Debit & Retry Handling**    | API docs state **`1 + 3` default retry policy** (initial + up to 3 hourly retries for eligible temporary failures, then `ON_HOLD`), whereas marketing pages claim "up to 9 retries." **Must confirm exact enabled policy in `STEP-026`.** | Automated smart retries within NPCI limits (`subscription.pending` → `subscription.halted` when exhausted).                                                                  |
| **Cancellation & Revocation**        | Merchant API/dashboard cancel + customer UPI app revocation webhook.                                                                                                                                                                      | Merchant API cancel (`cancel_at_cycle_end: 1` or immediate) + customer UPI app revocation webhook.                                                                           |
| **Refund Handling**                  | Subscription refund API + `SUBSCRIPTION_REFUND_STATUS` webhook.                                                                                                                                                                           | Standard Payments Refund API against `payment_id`.                                                                                                                           |
| **Webhooks & Verification**          | Dedicated Subscriptions webhook tab; verify `x-webhook-signature` on raw body.                                                                                                                                                            | `subscription.authenticated`, `.activated`, `.charged`, `.pending`, `.halted`, `.paused`, `.resumed`, `.cancelled`; verify `X-Razorpay-Signature` (HMAC-SHA256 on raw body). |
| **Sandbox Availability**             | Yes, test environment available post-signup; Subscriptions feature must be enabled.                                                                                                                                                       | Yes, Test Mode available; **UPI AutoPay is not enabled by default** and must be requested for Test & Live modes.                                                             |
| **Production Onboarding & KYC**      | Individual/freelancer & sole-proprietorship KYC (PAN, Aadhaar/OVD, bank account; GSTIN/Udyam/Trade License conditional).                                                                                                                  | Individual & sole-proprietor KYC (PAN, Aadhaar, bank account); **strict live website review** requiring Pricing, Terms, Privacy, Refund/Cancellation, and Contact Us pages.  |
| **Documentation Quality**            | Good structured API docs; minor discrepancy between API `1+3` retry docs and marketing claims.                                                                                                                                            | Mature, extensive docs and clearer checkout SDK/QR documentation; explicit note that UPI AutoPay subscriptions don't support mid-cycle edits.                                |
| **Pricing & Commercial Constraints** | Per-transaction success fee / TDR agreed post-KYC; zero fixed API rate published for all tiers.                                                                                                                                           | Standard gateway ~2% + GST baseline; Subscriptions/UPI AutoPay MDR confirmed per merchant agreement post-KYC.                                                                |
| **Account Eligibility & Legal**      | Subject to Cashfree merchant-account enablement and mandate-registration conditions.                                                                                                                                                      | Subject to Razorpay risk/compliance approval and explicit UPI AutoPay feature enablement.                                                                                    |

### 3.3 Regulatory & Compliance Research (India — RBI & NPCI)

#### Official Regulatory Obligations vs. Provider Behaviour

- **Authoritative Framework:** Reserve Bank of India (RBI) — _Digital Payments – E-Mandate Framework, 2026_ (issued & effective **April 21, 2026**), consolidating recurring payment directions across cards, PPIs, and UPI, alongside **NPCI UPI AutoPay** operating guidelines.
- **Mandate Consent & AFA:** Initial e-mandate registration (and first recurring debit) requires Additional Factor of Authentication (AFA, e.g., UPI PIN) with explicit mandate validity period communicated.
- **₹15,000 General AFA Threshold:** Subsequent recurring debits up to **₹15,000 per transaction** execute automatically without additional AFA. Transactions **above ₹15,000** require AFA for that cycle. _(Note: The ₹1,00,000 enhanced limit applies only to Mutual Funds, Insurance, and Credit Card bills—**not** ordinary SaaS subscriptions like Nimphy.)_
- **≥24-Hour Pre-Debit Notification (PDN):** Customers must receive a PDN **at least 24 hours before** each scheduled debit stating merchant name, amount, debit date, and reference, allowing opt-out/cancellation prior to debit. _(Provider responsibility: Cashfree/Razorpay/issuers dispatch PDNs; Nimphy must track notification state and never trigger surprise unnotified debits.)_
- **Revocation & Portability:** Customers can pause, modify, or revoke any UPI AutoPay mandate at any time in their UPI app (and port mandates across UPI apps under NPCI rules). Revocation immediately halts future debits.
- **Provider vs. Regulatory Boundary:** The ₹15,000 AFA threshold and 24h PDN are **RBI/NPCI rules**. Checkout modes (Dynamic QR vs. Intent), retry counts (`1+3` vs. smart retries), and `ON_HOLD`/`halted` states are **PSP-specific**.

#### Matters Requiring Professional Legal / Tax / Compliance Review (`OQ-009`, `OQ-011`)

1. **GST & Export of Services:** Domestic INR GST thresholds/invoicing vs. zero-rated export of services for international PayPal USD receipts (LUT, FIRA/FIRC, RBI Purpose Code selection).
2. **Data Retention (`OQ-011`):** Statutory retention periods for orders, subscriptions, invoices, and tombstoned user IDs under Indian tax/company law and privacy laws.
3. **Mandatory Website Disclosures:** Terms of Service, Privacy Policy, Refund & Cancellation Policy, and Pricing pages required before PSP Live KYC approval.

---

## 4. One-Time Purchase & Subscription Coexistence Architecture (`OQ-017`)

To honour both `STEP-025` (`ADR-018`) and the **2026-12-20** owner direction, **one-time purchases and subscriptions must coexist as distinct grant sources in a shared, provider-independent entitlement layer**:

1. **Preserve `STEP-025` & `007_payments_schema.sql` Intact:**
   - Existing `orders`, `price_points`, `payment_events`, per-case `entitlements`, `settleCapture`, and `EP-015`–`EP-017` remain valid and untouched for one-time `dossier_export` purchases.
   - `STEP-038` must be **reconciled** (not blindly executed as "delete one-time checkout"): if one-time purchases remain part of the product offering, `DossierCheckoutPanel` / `EP-016` evolve into a unified checkout choice (One-Time Case Unlock vs. Subscribe) rather than being deleted.
2. **Provider-Independent Entitlement Model:**
   - Capabilities (`dossier_export`, future `CREATE`/`PRODUCE` features) query an abstract **Entitlement Resolver**, **never** raw `paypal_subscription_id`, `cashfree_sub_id`, or `orders.id`.
   - Every entitlement grant records:
     - `grant_source` ∈ `{ 'one_time_order', 'subscription', 'explicit_grant' }`
     - `scope` (e.g., `'dossier_export'`, `'pro_workspace'`)
     - `case_id` (`uuid | null` — non-null for per-case `one_time_order`, `null` for account-wide `subscription`)
     - `source_id` (FK/reference to `orders.id`, `subscriptions.id`, or `commercial_grants.id`)
     - `status` ∈ `{ 'active', 'revoked', 'expired' }`, `valid_from`, `valid_until`, `revoke_reason`.
3. **Coexistence & Precedence Rules:**
   - **Multiple Sources:** A customer may hold an active per-case one-time entitlement on Case A **and** an active subscription. Access check evaluates: `hasActiveAccountSubscription(userId, scope) OR hasActiveCaseEntitlement(userId, caseId, scope) OR hasActiveExplicitGrant(...)`.
   - **Subscription Expiry / Cancellation / Suspension:** Revokes or expires **only** the `subscription` grant. Any previously purchased `one_time_order` per-case entitlement on Case A remains **`active`** under `ADR-018`!
   - **Refunds & Reversals:** A refund on a one-time order revokes only that order's entitlement; a refund/chargeback on a subscription revokes/suspends only the subscription grant.
   - **Upgrades & Downgrades:** Update the `subscription` grant's tier/quotas without touching historical `one_time_order` grants.
   - **Zero Client Trust (`INV-13`):** Access is granted **only** after verified server-side provider state is persisted in PostgreSQL.

---

## 5. Proposed Subscription Lifecycle & Reliability Model

### 5.1 Unified Lifecycle States (`subscriptions.status`)

1. `CREATED`: Local subscription record created before PSP call (Tx A).
2. `AUTHORIZATION_PENDING`: PSP subscription/mandate session created; awaiting buyer UPI PIN / PayPal approval.
3. `ACTIVE`: Mandate/subscription authorized and initial payment (or verified activation) persisted.
4. `RENEWAL_DUE`: Billing period boundary reached; awaiting cycle charge webhook/sync.
5. _(Transition `RENEWAL_SUCCESSFUL`)_: Verified `PAYMENT.SALE.COMPLETED` / `SUBSCRIPTION_PAYMENT_SUCCESS` / `subscription.charged` advances `current_period_start`/`end` and returns status to `ACTIVE`.
6. `PAST_DUE` / `RETRY_PENDING`: Cycle debit failed (`PAYMENT_FAILED`); PSP automated retry in progress.
7. `GRACE_PERIOD`: _(If approved in `OQ-016`)_ Retries exhausted; limited grace window before access cutoff.
8. `SUSPENDED_OR_REVOKED`: Customer revoked UPI mandate in external app, PayPal suspended subscription, or verified refund/chargeback occurred.
9. `CANCELLED_AT_PERIOD_END` _(or `CANCELLED_IMMEDIATELY` if chosen)_: User/merchant cancelled; retains access until `current_period_end` if period-end.
10. `EXPIRED`: Current paid period or grace period elapsed without renewal, or `AUTHORIZATION_PENDING` abandoned past TTL.

_(Note: Provider semantics differ—e.g., Cashfree `ON_HOLD`, Razorpay `pending`/`halted`, PayPal `SUSPENDED`—so adapters map provider states into this canonical state machine rather than leaking PSP enums into domain logic.)_

### 5.2 Reliability & Concurrency Controls

- **Duplicate Webhooks:** Persist-then-process inbox (`Tx P` `ON CONFLICT (provider, provider_event_id) DO NOTHING`) + `FOR UPDATE SKIP LOCKED` lease claiming (`payment-event-claim.ts`).
- **Out-of-Order Events:** Pure state-machine transition guards reject/ignore stale events (e.g., activation arriving after cancellation) or trigger read-only PSP `getSubscription()` reconciliation when state jumps occur.
- **Missing Webhooks & Provider Timeouts:** Scheduled reconciliation job polls `AUTHORIZATION_PENDING` (past TTL) and `RENEWAL_DUE`/`PAST_DUE` subscriptions via read-only `getSubscription()`, using Tx A → HTTP → Tx B (never holding DB locks across PSP HTTP calls).
- **Concurrent Updates:** Global lock order (`app_users → subscriptions → recurring_payments → subscription_entitlements → webhook_events`) prevents deadlocks between webhooks, sweepers, and user cancellations.
- **Three-Way Separation:** `subscriptions.status` (billing agreement), `recurring_payments.status` (individual cycle charge), and `settlement_records.status` (merchant bank payout) remain independent. Customer access follows verified subscription/payment state, **never** bank settlement timing.

---

## 6. Architecture Review Against Nimphy Standards

- **Provider Abstraction (`P-10`):** Define `SubscriptionProviderPort` in `@nimphy/payments` (`createPlan`, `createSubscription`, `getSubscription`, `cancelSubscription`, `pauseSubscription`, `resumeSubscription`, `verifyWebhookSignature`, `fetchSettlementReport`) with `FakeSubscriptionProviderAdapter` for deterministic tests. Extract only genuinely neutral utilities from `STEP-025` (`PaymentError`, `PaymentConfigError`, `redactString`, `computeUuidV5`, `fetchWithTimeout`, `webhook-backoff.ts`).
- **Domain Boundaries (`P-01`, `doc 03`):** `@nimphy/payments` depends **only** on `@nimphy/domain`. Pure subscription, recurring-payment, and entitlement-resolution functions must have 100% branch coverage and zero I/O.
- **Persistence & Audit (`P-03`, `P-04`):** New tables (`subscription_plans`, `subscriptions`, `recurring_payments`, `subscription_entitlements` or unified `entitlement_grants`, `settlement_records`, generalized `webhook_events`) enforce `ON DELETE RESTRICT` on user links, `raw_body` one-way redaction triggers, and `audit_log` entries for every state change.
- **API Boundaries (`apps/web`):** Route handlers remain thin: parse Zod schemas (`P-05`), check Clerk auth & ownership (`P-06`), enforce `Idempotency-Key`, and delegate to use-cases.
- **Step 025 Preservation:** Zero modifications to `orders`, `settleCapture`, or `PayPalSandboxAdapter` Orders v2 contracts during this review.

---

## 7. Structured Decision Register (`OQ-015`–`OQ-018`)

### Decision `OQ-015`: Subscription Packaging, Plans, Trials, and Usage Limits

1. **Exact Question:** What subscription plans, billing intervals, free vs. paid boundaries, trial rules, and usage limits/quotas should Nimphy adopt?
2. **Available Options:**
   - _Option A:_ Free Preview + 1 Paid Individual Plan (Monthly/Annual) + Coexisting One-Time Dossier Purchase (fair-use caps, no credits).
   - _Option B:_ Multi-tier subscriptions (e.g., Starter/Pro/Team) + credit system.
   - _Option C:_ Per-pillar separate subscriptions.
3. **Advantages & Disadvantages:** Option A minimizes UX/engineering complexity and matches current `PER-1` focus; Option B/C risk premature complexity and unvalidated pricing matrices (`doc 02 §6`).
4. **Official Evidence:** Comparable publishing tools use Free-Preview-to-Export (Vellum), One-Time (Atticus $147, Scrivener $59.99), or simple Monthly/Annual tiers (Book Bolt $19.99–$35.99/mo, Dabble $15–$49/mo).
5. **Technical Consequences:** Option A requires a single `subscription_plans` table with monthly/annual price points and simple server-side quota counters; Option B/C require credit ledgers and multi-seat RBAC.
6. **Commercial Consequences:** Option A avoids locking out episodic 1-book authors while capturing repeat publishers via annual/monthly plans.
7. **Dependencies:** `OQ-002` (primary persona), `OQ-017` (coexistence), `OQ-018` (PSP approval).
8. **Recommended Option & Reasoning:** **Option A** — simplest viable model aligned with `P-02` (Simplicity first) and `OQ-004` (existing free preview).
9. **Confidence & Unresolved Assumptions:** High architectural confidence; **low pricing confidence** until WTP interviews/concierge validation (`OQ-008`) establish USD/INR price points and fair-use numbers.
10. **Explicit Owner Approval Required:** Owner must approve tier structure, exact USD/INR prices (for `STEP-027`), trial decision, and exact fair-use quota numbers.

### Decision `OQ-016`: Subscription Lifecycle, Renewal, Cancellation, Refund & Deletion Policies

1. **Exact Question:** What are the exact policies for billing-period timezone, renewal retries, grace periods, cancellation timing, upgrades/downgrades, refunds, and account deletion?
2. **Available Options:**
   - _Option A (Recommended Defaults):_ UTC ledger boundaries; follow PSP retry window + short configurable grace period (e.g., 3–7 days); cancel at period end (`CANCELLED_AT_PERIOD_END`); plan interval changes take effect at next renewal (no mid-cycle proration in v1); no automated self-serve refunds (manual review; verified refunds/reversals revoke access immediately); account deletion cancels active PSP mandate/subscription first and retains minimized ledger.
   - _Option B:_ Immediate cancellation with prorated refunds and custom mid-cycle proration math.
3. **Advantages & Disadvantages:** Option A eliminates error-prone proration/refund math across heterogeneous PSPs (especially Razorpay UPI AutoPay, which disallows mid-cycle subscription edits); Option B increases support/accounting complexity.
4. **Official Evidence:** Razorpay docs note UPI AutoPay subscriptions do not support mid-cycle edits; RBI 2026 E-Mandate Framework requires ≥24h PDN and honours user mandate revocation in UPI apps.
5. **Technical Consequences:** Option A keeps `@nimphy/payments` state machines clean and deterministic without proration credit ledgers.
6. **Commercial Consequences:** Period-end cancellation is industry standard and reduces involuntary churn/disputes; lack of self-serve refunds requires clear pre-checkout disclosure.
7. **Dependencies:** `OQ-011` (legal retention), `OQ-018` (PSP retry schedules), `STEP-040` (two-phase deletion).
8. **Recommended Option & Reasoning:** **Option A** — aligns with PSP constraints and `P-02`.
9. **Confidence & Unresolved Assumptions:** High technical confidence; exact grace-period days and refund policy text require owner + legal sign-off.
10. **Explicit Owner Approval Required:** Owner must ratify grace-period duration, cancellation timing, proration deferral, and refund policy in `STEP-027`.

### Decision `OQ-017`: Coexistence of One-Time Purchases and Subscriptions

1. **Exact Question:** How should `STEP-025` one-time purchases, historical `ADR-018` entitlements, and new subscriptions coexist, and how should `ADR-027` / `STEP-038` be reconciled?
2. **Available Options:**
   - _Option A (Recommended — Coexistence):_ Preserve `STEP-025` one-time checkout and historical `ADR-018` per-case entitlements; update `ADR-027` and `STEP-038` so one-time purchase and subscription checkout coexist behind a unified provider-independent entitlement resolver.
   - _Option B (Original `ADR-027` Draft):_ Retire customer-facing one-time checkout in `STEP-038` (subscription-only), preserving only historical one-time entitlements.
3. **Advantages & Disadvantages:** Option A directly implements the **2026-12-20** owner-approved product strategy and serves episodic authors; Option B contradicts the 2026-12-20 coexistence mandate.
4. **Official Evidence:** `docs/product-strategy.md` §9 (2026-12-20); `STEP-025` (`orders`, `entitlements` already implemented and sandbox-verified).
5. **Technical Consequences:** Entitlement checks in `STEP-035` must evaluate both `subscription_entitlements` and per-case `entitlements` (or a unified `entitlement_grants` view); `STEP-038` is scoped to UX integration rather than deleting `EP-016`/`DossierCheckoutPanel`.
6. **Commercial Consequences:** Maximizes conversion across both 1-book authors and multi-title subscribers.
7. **Dependencies:** `ADR-018` (Accepted), `ADR-027` (Proposed), `STEP-035`, `STEP-038`.
8. **Recommended Option & Reasoning:** **Option A** — mandatory to align `ADR-027` with the 2026-12-20 owner-approved direction.
9. **Confidence & Unresolved Assumptions:** High; awaits owner confirmation on whether `EP-016` remains PayPal-only for international one-time or also adds India UPI one-time checkout later.
10. **Explicit Owner Approval Required:** Owner must formally amend `ADR-027` and `STEP-038` scope from "subscription-only retirement" to "coexistence."

### Decision `OQ-018`: India and International Payment Provider Selection (`STEP-026`)

1. **Exact Question:** Which PSP should Nimphy select for India UPI AutoPay (Cashfree vs. Razorpay), and is PayPal Subscriptions eligible/approved for Nimphy's India-based individual-operated business?
2. **Available Options:**
   - _India:_ **Option I-1:** Razorpay Subscriptions (UPI AutoPay + Dynamic QR); **Option I-2:** Cashfree Subscriptions (UPI AutoPay).
   - _International:_ **Option G-1:** PayPal Subscriptions (if approved in `STEP-026`); **Option G-2:** Defer international subscriptions or evaluate a Merchant of Record (Paddle / Lemon Squeezy) via separate ADR if PayPal Subscriptions is rejected.
3. **Advantages & Disadvantages:** Razorpay has mature docs, explicit Dynamic QR mandate support, and smart retries, but requires strict website policy review and explicit UPI AutoPay enablement. Cashfree has strong API docs and `SUBSCRIPTION_PAYMENT_NOTIFICATION_INITIATED` webhook visibility, but requires confirming `1+3` vs. `9` retry behaviour. PayPal Subscriptions leverages `STEP-025` OAuth/webhook infra, but excludes INR and requires India Business underwriting + FIRA/Purpose Code compliance.
4. **Official Evidence:** Cashfree docs, Razorpay docs, PayPal Subscriptions/India Business docs, RBI _Digital Payments – E-Mandate Framework, 2026_ (all verified 2026-12-20).
5. **Technical Consequences:** Both India PSPs sit behind `SubscriptionProviderPort` (`STEP-029`), so provider choice is reversible (`P-10`) before `STEP-030` implementation.
6. **Commercial Consequences:** Unapproved live KYC blocks production launch; international sales cannot launch without `G-1` or `G-2`.
7. **Dependencies:** External merchant KYC, live policy pages (Terms, Privacy, Refund, Pricing), CA advice on RBI Purpose Code & GST.
8. **Recommended Option & Reasoning:** **Complete `STEP-026` onboarding check with Razorpay (primary candidate for India due to Dynamic QR + mature docs) and PayPal India Business (for International)**, while keeping `SubscriptionProviderPort` abstract so Cashfree or an MoR fallback can be swapped cleanly if underwriting rejects either.
9. **Confidence & Unresolved Assumptions:** **Conditional / Unverified** until live KYC and sandbox/production feature flags are confirmed in writing by the PSPs.
10. **Explicit Owner Approval Required:** Owner must execute `STEP-026` KYC/onboarding and sign off on the selected India PSP and International strategy before `STEP-030`/`STEP-031`.

---

## 8. Research Sources & Verification Dates

All external sources were accessed and verified on **2026-12-20**:

1. **Reserve Bank of India (RBI)** — _Digital Payments – E-Mandate Framework, 2026_ (Issued April 21, 2026): `https://www.rbi.org.in/` (Accessed 2026-12-20)
2. **National Payments Corporation of India (NPCI)** — _UPI AutoPay Operating Guidelines, Limits & Mandate Portability_: `https://www.npci.org.in/` (Accessed 2026-12-20)
3. **PayPal Developer** — _Subscriptions API, Billing Plans, Webhooks, Signature Verification, Refunds & Disputes_: `https://developer.paypal.com/docs/subscriptions/`, `https://developer.paypal.com/api/rest/webhooks/event-names/` (Accessed 2026-12-20)
4. **PayPal India** — _Business Accounts, KYC & Automated Digital FIRA_: `https://www.paypal.com/in/webapps/mpp/know-your-customer`, `https://www.paypal.com/in/business` (Accessed 2026-12-20)
5. **Cashfree Payments** — _Subscriptions & UPI AutoPay Documentation, Webhooks & Retry Policy_: `https://www.cashfree.com/docs/payments/subscription/overview`, `https://www.cashfree.com/docs/payments/subscription/upi-autopay` (Accessed 2026-12-20)
6. **Razorpay** — _Subscriptions & UPI AutoPay Documentation, Webhooks, Smart Retries & KYC_: `https://razorpay.com/docs/payments/subscriptions/`, `https://razorpay.com/docs/payments/subscriptions/upi-autopay/` (Accessed 2026-12-20)
7. **Comparable Publishing SaaS Pricing (Published Web Pages, Accessed 2026-12-20):** Publisher Rocket (`$199`), Vellum (`$199.99`/`$249.99`), Atticus (`$147`), Scrivener (`$59.99`/`$95`), Book Bolt (`$23.99–$35.99/mo`), Dabble (`$15–$49/mo`, `$699` lifetime), Sudowrite (`$10–$59/mo`), Plottr (`$60/yr`–`$129/yr`, `$150–$649` lifetime), Reedsy Studio (`Free` + `$4.99–$7.99/mo` add-ons).
