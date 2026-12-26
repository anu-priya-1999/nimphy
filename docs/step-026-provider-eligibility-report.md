# STEP-026 — External Payment Provider Onboarding, Eligibility Research & Architectural Decision Gate

**Document Status:** Research & Decision Gate Complete (2026-12-22) — **External Owner KYC & Provider Written Confirmations Pending**\
**Roadmap Step:** `STEP-026` ([17-implementation-roadmap.md](architecture/17-implementation-roadmap.md))\
**Related ADRs & Open Questions:** `ADR-027` (`Proposed`), `ADR-028` (`Accepted`), `OQ-018` (`OPEN` — awaiting owner onboarding & written provider confirmation)\
**Research Date / Date Accessed:** `2026-12-22`

> **Governance Notice:** This document is a **research, eligibility, and onboarding decision-gate deliverable**. Public API documentation does **not** establish production merchant approval for Nimphy's specific business account. No provider accounts have been opened, no legal terms have been accepted, no KYC documents have been submitted, no outreach emails have been sent, and no payment adapter code has been written. All commercial pricing, quotas, and lifecycle policies remain unapproved (`STEP-027` / `OQ-015`–`OQ-017`; `ADR-027` remains `Proposed`).

---

## 1. Executive Summary & Approved Commercial Baseline

Nimphy's approved commercial model (`ADR-028`, Accepted 2026-12-21) is **subscription-only** with **exactly three plans**:

| Plan        | Billing                                                      |
| ----------- | ------------------------------------------------------------ |
| `Free`      | Permanent (`free_permanent`)                                 |
| `Creator`   | Monthly and annual (`creator_monthly`, `creator_annual`)     |
| `Publisher` | Monthly and annual (`publisher_monthly`, `publisher_annual`) |

One-time purchases, per-dossier payments, and pay-per-export products are explicitly prohibited.

### High-Level Gate Conclusions (As of 2026-12-22)

1. **India Domestic Recurring Payments (UPI AutoPay — Cashfree vs. Razorpay):**
   - **Razorpay Domestic UPI AutoPay** is **`CONDITIONALLY_ELIGIBLE`** for both **monthly and annual UPI AutoPay** in INR. Razorpay's official UPI AutoPay documentation explicitly lists `daily`, `weekly`, `monthly`, `quarterly`, `yearly`, and `as_presented` frequencies, supports Dynamic QR and UPI Intent on Standard Checkout, and supports Individual / Sole Proprietor SaaS onboarding subject to KYC and strict live website policy review. However, UPI AutoPay is **not enabled by default** and requires explicit Test & Live mode enablement and merchant underwriting approval.
   - **Cashfree Domestic UPI AutoPay** is **`CONDITIONALLY_ELIGIBLE`** for **monthly UPI AutoPay** in INR, and **`UNKNOWN_NEEDS_CONFIRMATION`** for **annual UPI AutoPay**. Cashfree's official documentation contains a direct discrepancy: the UPI AutoPay Rules page (`https://www.cashfree.com/docs/payments/subscription/upi-autopay`) documents `YEAR` with interval `1`, whereas the Subscription FAQ (`https://www.cashfree.com/docs/payments/subscription/faq`) lists UPI frequencies as `daily`, `weekly`, `monthly`, and `ad-hoc`, omitting `yearly`. Additionally, Cashfree's UPI AutoPay developer docs specify an initial attempt plus up to 3 automatic retries (`4` total attempts, at least `1` hour apart for eligible temporary customer-side failures), whereas marketing pages mention up to 9 retries without reconciliation to the UPI subscription API flow.
2. **International Recurring Payments (Cashfree International, Razorpay International, PayPal Subscriptions):**
   - **Cashfree International Recurring Cards** is **`CONDITIONALLY_ELIGIBLE`** (not `NOT_ELIGIBLE`): Cashfree Subscriptions supports Standing Instructions (SI) on Indian and international cards (Visa/Mastercard), and Cashfree's International Payment Gateway / Pay Native supports 140+ currencies with INR settlement. However, the international-card subscription API and the international gateway's 140+ currency functionality **must not be assumed to be identical products or integration paths**; exact subscription method, accepted billing currencies, settlement currency, account activation, SaaS eligibility, and international recurring-card restrictions require written Cashfree confirmation.
   - **Razorpay International Recurring Cards** is **`CONDITIONALLY_ELIGIBLE`**: Razorpay Subscriptions publicly supports recurring international card payments (Visa, Mastercard, Amex; Diners/Discover via support) across 100+ currencies with INR settlement, subject to explicit International Payments + recurring card mandate enablement and banking partner underwriting.
   - **PayPal India** is **`NOT_ELIGIBLE`** for **INR** billing or **domestic Indian customer payments** (PayPal India processes cross-border export receipts only, and the Subscriptions REST API does not support INR).
   - **PayPal Subscriptions REST API (USD/EUR/international)** is **`CONDITIONALLY_ELIGIBLE` / `UNKNOWN_NEEDS_CONFIRMATION`** for an ordinary India-based Individual / Sole Proprietor SaaS merchant: while PayPal India supports Individual/Sole Proprietor Business Accounts for cross-border service exports (requiring PAN, KYC, RBI Purpose Code, and FIRA), PayPal's Subscriptions API documentation restricts certain partner/platform onboarding flows to **select partners** with a **Build Notation (BN) code**, and existing PayPal Orders v2 sandbox credentials do **not** guarantee production Subscriptions REST API approval.
3. **Recommended Strategy:** Adopt a **split regional architecture** (already supported by `SubscriptionProviderPort` in `@nimphy/payments`):
   - **Domestic India (INR):** Prioritize **Razorpay Domestic UPI** (primary candidate due to explicit `yearly` UPI AutoPay documentation and Dynamic QR support) or **Cashfree Domestic UPI** (secondary candidate, gated on written confirmation of annual UPI AutoPay support and retry policy).
   - **International (Non-INR):** Evaluate **PayPal Subscriptions**, **Razorpay International Recurring Cards**, and **Cashfree International Recurring Cards** in parallel during `STEP-026` owner onboarding and written provider confirmation (do not automatically select PayPal as the sole international provider); if direct PSP/PayPal access is denied or unsuitable for SaaS recurring cards, formally evaluate a Merchant of Record (e.g., Paddle / Lemon Squeezy) via a dedicated ADR before `STEP-031`.

---

## 2. India Domestic & International — Cashfree Evaluation

### 2.1 Merchant Eligibility & Onboarding

| Aspect                                      | Documented Finding                                                                                                                                                                                                                                                                                                                                          | Confidence | What Source Does Not Establish                                                                              |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------- |
| **Accepted Indian Entity Types**            | Cashfree supports Individual / Freelancer, Sole Proprietorship, Partnership, LLP, and Private/Public Limited Companies ([Cashfree Subscriptions Introduction](https://www.cashfree.com/docs/payments/subscription/introduction)).                                                                                                                           | `HIGH`     | Whether Nimphy's specific entity and SaaS category will pass risk underwriting.                             |
| **Individual / Sole Proprietor Onboarding** | Supported. Requires Proprietor's PAN, Officially Valid Document (Aadhaar preferred for OTP/DigiLocker, Passport, Voter ID, Driving License), and matching bank account proof (cancelled cheque/statement). Sole proprietorships under a trade name typically require business existence proof (GSTIN, Udyam/MSME, or Shop & Establishment / Trade License). | `HIGH`     | Exact minimum business-proof document accepted if Nimphy is an unregistered individual without Udyam/GSTIN. |
| **SaaS & Digital-Product Acceptance**       | Software / SaaS / Digital Services are accepted merchant categories subject to website compliance and risk review.                                                                                                                                                                                                                                          | `HIGH`     | Pre-approval for Nimphy's publishing-intelligence SaaS positioning without live website review.             |
| **Website & Policy Requirements**           | Live, functional website displaying product/pricing, Terms & Conditions, Privacy Policy, Refund & Cancellation Policy, and contact information.                                                                                                                                                                                                             | `HIGH`     | Whether a staging or pre-launch URL suffices for Test vs. Live activation.                                  |
| **GST Requirements**                        | Not universally mandatory at initial signup for below-threshold sole proprietors, though GSTIN may be requested for business proof or tax compliance depending on turnover.                                                                                                                                                                                 | `MEDIUM`   | Nimphy's specific GST registration obligation (requires CA/tax review).                                     |
| **Production Activation & Underwriting**    | Account activation and Subscriptions / UPI AutoPay / International enablement require KYC verification, website policy review, and Cashfree risk/compliance approval.                                                                                                                                                                                       | `HIGH`     | Exact turnaround SLA for Nimphy's account; separate product-level enablement conditions.                    |

### 2.2 Domestic INR UPI AutoPay Capabilities & Retry Policy

- **Mandate Creation & Authentication:** Supports `PERIODIC` and `ON_DEMAND` plans (`POST /pg/plans`, `POST /pg/subscriptions`). Customer authorizes the mandate in their UPI app via UPI PIN (first AFA), optionally with a ₹1 or initial authorization debit (`authorization_details.authorization_amount_refund` controls auto-refund of auth amount) ([Cashfree UPI AutoPay Rules](https://www.cashfree.com/docs/payments/subscription/upi-autopay)).
- **Subsequent Recurring Debits:** Automated for debits ≤ ₹15,000 without fresh UPI PIN; debits > ₹15,000 require AFA per RBI rules.
- **Pre-Debit Notification (PDN):** Automated by default in standard `PERIODIC` mode (`SUBSCRIPTION_PAYMENT_NOTIFICATION_INITIATED` webhook), sent at least 24 hours in advance; if PDN fails, Cashfree retries PDN once an hour up to 6 times (7 attempts total). In "Controlled Charging" mode, the merchant must trigger PDN ≥24 hours before execution.
- **Revocation, Pause & Cancellation:** Merchant can pause/cancel via API/dashboard; customer can pause/revoke in their UPI app, relayed asynchronously via `SUBSCRIPTION_STATUS_CHANGED` (`ACTIVE`, `ON_HOLD`, `COMPLETED`, `CANCELLED`).
- **Failed Debits & Retry Policy (Primary Reference — UPI AutoPay Developer Docs):**
  - Per [Cashfree UPI AutoPay Rules](https://www.cashfree.com/docs/payments/subscription/upi-autopay), automated retries apply **only to eligible temporary customer-side debit failures** (e.g., low account balance, brief bank network issue, inactive-not-closed account):
    - **Initial attempt plus up to 3 automatic retries** (`4` total attempts).
    - Executed **at least 1 hour apart** (same day).
    - **No retries** are performed for **broken/revoked mandates** or **regulatory/banking blocks**.
    - Controlled Charging disables automatic retries.
  - **Marketing Statement Discrepancy:** Cashfree's broader marketing material mentions up to **9 retries**; this statement **has not been reconciled** with the detailed UPI AutoPay subscription API flow and must not be assumed or hardcoded without written confirmation.
- **Refunds & Webhooks:** Full/partial refunds via Refund API tracked asynchronously via `SUBSCRIPTION_REFUND_STATUS`. Key webhooks: `SUBSCRIPTION_STATUS_CHANGED`, `SUBSCRIPTION_AUTH_STATUS`, `SUBSCRIPTION_PAYMENT_NOTIFICATION_INITIATED`, `SUBSCRIPTION_PAYMENT_SUCCESS`, `SUBSCRIPTION_PAYMENT_FAILED`, `SUBSCRIPTION_PAYMENT_CANCELLED`. Verified via `x-webhook-signature` on raw request body.
- **Sandbox:** Test environment available post-signup; Subscriptions feature must be enabled.

### 2.3 Reconciling Cashfree Annual UPI AutoPay & Provider-Specific AFA Enablement

- **Yearly Frequency Documentation:**
  1. Cashfree's **UPI AutoPay Rules page** (`https://www.cashfree.com/docs/payments/subscription/upi-autopay`) and **Create Plan API** (`plan_interval_type: "YEAR"`, `plan_intervals: 1`) document yearly frequency support for periodic UPI AutoPay mandates.
  2. However, Cashfree's **Subscription FAQ** (`https://www.cashfree.com/docs/payments/subscription/faq`) lists supported UPI AutoPay frequencies as **`daily`, `weekly`, `monthly`, and `ad-hoc`**, **omitting `yearly`**.
- **Provider-Specific AFA Enablement Requirements (Verified `2026-12-25`):**
  - Cashfree's public UPI AutoPay documentation specifies that recurring collections up to **₹15,000** operate without per-cycle AFA after initial mandate authorization, whereas mandates/transactions **exceeding ₹15,000** (such as annual plans) require **explicit AFA enablement**, which is **disabled by default** on merchant accounts and must be requested via Cashfree Support / account manager.
  - Per RBI's 2026 E-mandate Framework, Nimphy (ordinary SaaS) does **not** qualify for the ₹1,00,000 no-AFA exemption.
- **Assessment & Gate Status:** Public documentation of `YEAR` / `plan_interval_type = YEAR` and AFA enablement procedures **does not establish production merchant approval** for Nimphy's account.
- **Status:** **`UNKNOWN_NEEDS_CONFIRMATION`**. Must obtain explicit written confirmation from Cashfree regarding both annual (`YEAR` interval `1`) UPI AutoPay production support for SaaS and account-level AFA enablement above ₹15,000.

### 2.4 Cashfree International Recurring-Card & Multi-Currency Evaluation

Cashfree's official documentation establishes that Cashfree is **not** limited to domestic INR UPI AutoPay:

1. **Domestic INR UPI AutoPay:** `CONDITIONALLY_ELIGIBLE` (monthly) / `UNKNOWN_NEEDS_CONFIRMATION` (annual) — INR only via NPCI UPI AutoPay (`POST /pg/plans`, `POST /pg/subscriptions`).
2. **International Recurring-Card Subscriptions:** **`CONDITIONALLY_ELIGIBLE`** — Cashfree Subscriptions documents **Standing Instructions (SI) on Cards** supporting both **Indian and International Cards** (Visa and Mastercard), with mandate limits up to ₹1,00,00,000 and 2FA/OTP authentication where required by the issuing bank ([Cashfree Subscriptions Payment Methods](https://www.cashfree.com/docs/payments/subscription/introduction)).
3. **International Customer Local-Currency Billing:** **`CONDITIONALLY_ELIGIBLE`** — Cashfree's **International Payment Gateway (IPG) / Pay Native** supports **140+ currencies** for international cards ([Cashfree International Payments Docs](https://www.cashfree.com/docs/payments/international-payments)). **Critical distinction:** Do **not** assume the international-card subscription API (`POST /pg/plans` + `POST /pg/subscriptions` with card SI) and the International Payment Gateway's 140+ currency / Pay Native functionality are identical products or integration paths.
4. **International Settlement to an Indian Merchant:** **`CONDITIONALLY_ELIGIBLE`** — Cashfree international collections settle in **INR** to the merchant's verified Indian bank account with e-FIRS/FIRS compliance reporting, subject to risk/underwriting approval.

**Required Written Provider Confirmations for Cashfree International:**
Before relying on Cashfree for international recurring billing, Nimphy must obtain written confirmation of:

- exact **international subscription method** and integration route (Subscriptions API card SI vs. IPG/Pay Native);
- exact **accepted billing currencies** for recurring subscriptions (e.g., USD, EUR, GBP vs. INR-denominated international card charges);
- **settlement currency** (INR) and FX/conversion handling;
- **account activation** and underwriting requirements for international recurring cards;
- **SaaS merchant eligibility**;
- **international recurring-card restrictions** (e.g., 3DS/2FA requirements on subsequent cycles, card network limits such as Amex availability, or region exclusions).

---

## 3. India Domestic & International — Razorpay Evaluation

### 3.1 Merchant Eligibility & Onboarding

| Aspect                                      | Documented Finding                                                                                                                                                                                                                                                 | Confidence | What Source Does Not Establish                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | ---------------------------------------------------------------------------- |
| **Supported Entity Types**                  | Individual / Freelancer, Sole Proprietorship, Partnership, LLP, Private/Public Limited, Trust/Society ([Razorpay Subscriptions Docs](https://razorpay.com/docs/payments/subscriptions)).                                                                           | `HIGH`     | Account-specific underwriting outcome for Nimphy.                            |
| **Individual / Sole Proprietor Onboarding** | Supported via CKYC / DigiLocker or manual KYC + Video KYC. Requires PAN, Aadhaar/Passport/Voter ID, and bank proof (cancelled cheque/statement). Sole Proprietorships also submit 1–2 business proofs (Udyam/MSME, Shop & Establishment, GSTIN, or Trade License). | `HIGH`     | Whether Nimphy's chosen entity structure triggers additional manual review.  |
| **SaaS & Website Compliance**               | SaaS accepted, subject to **strict live website review**: must display live `https://` site, clear Pricing/billing cycles, Terms of Service, Privacy Policy, Refund & Cancellation Policy, and physical/email/phone contact details.                               | `HIGH`     | Approval of pre-launch site without live production domain.                  |
| **Activation & Feature Gating**             | **UPI AutoPay is not enabled by default** on standard Razorpay accounts; **International Payments** and international recurring card mandates must also be explicitly requested and enabled after KYC/underwriting.                                                | `HIGH`     | Approval timeline and whether Razorpay risk team imposes volume/ticket caps. |

### 3.2 Domestic INR UPI AutoPay Capabilities

- **Mandate Creation & Authentication:** `POST /plans` + `POST /subscriptions` + Standard Checkout SDK. Supports **UPI Intent** (mobile) and **Dynamic QR** (desktop web checkout, `qr_code.*` webhooks) ([Razorpay UPI AutoPay Docs](https://razorpay.com/docs/payments/subscriptions/supported-payment-methods#upi-autopay)). Customer authenticates once via UPI MPIN (minimum ₹1 or first-cycle auth).
- **Supported Frequencies:** Explicitly documents **Daily, Weekly, Monthly, Quarterly, Yearly, and As Presented** for UPI AutoPay (`token.frequency`). NPCI rules permit one successful scheduled debit per active cycle.
- **Mandate Limits & AFA:** ₹15,000 per-transaction AFA-free limit for general categories (including SaaS); > ₹15,000 requires AFA. Enhanced ₹1,00,000 limit does **not** apply to SaaS.
- **Pre-Debit Notification:** Automated by Razorpay ~24 hours before scheduled debit in compliance with RBI rules.
- **Revocation, Pause & Cancellation:** Merchant can cancel immediately or at cycle end (`cancel_at_cycle_end: 1`). Customer can pause/revoke in UPI app; customer-paused UPI mandates can only be resumed by the customer, and cancelled mandates cannot be restarted. UPI AutoPay subscriptions do **not** support mid-cycle plan edits.
- **Failed Debits, Retries & Refunds:** Automated smart retries within NPCI limits (`subscription.pending` → `subscription.halted` when exhausted). Refunds via Payments Refund API against `payment_id`.
- **Webhooks:** `subscription.authenticated`, `.activated`, `.charged`, `.pending`, `.halted`, `.paused`, `.resumed`, `.cancelled`; verified via `X-Razorpay-Signature` (HMAC-SHA256 on raw body).
- **Sandbox:** Test Mode available (`success@razorpay` / `failure@razorpay` simulation), but UPI AutoPay must be enabled on the test account.

### 3.3 International Recurring-Card Subscriptions & Commercial Terms

- **International Recurring Cards:** **`CONDITIONALLY_ELIGIBLE`** — Razorpay Subscriptions publicly supports recurring international card payments (Visa, Mastercard, American Express; Diners Club and Discover via support activation) across **100+ foreign currencies** (`POST /v1/plans` in customer's currency + `POST /v1/subscriptions` + tokenised card SI), settling in **INR** to the Indian merchant's bank account ([Razorpay Supported Payment Methods](https://razorpay.com/docs/payments/subscriptions/supported-payment-methods)).
- **Gating & Underwriting:** Requires explicit activation under **Account & Settings → International payments**, banking partner risk review, and compliant website policy pages. Public international card support does **not** guarantee account-specific production approval for Nimphy.
- **Annual Frequency (UPI AutoPay):** Explicitly documented as supported (`yearly` frequency in UPI AutoPay documentation) in **INR**. Still requires account-level UPI AutoPay activation and confirmation that no SaaS-tier restriction applies.
- **Published Pricing:** ₹0 setup fee and ₹0 AMC; standard domestic gateway baseline ~**2.0%–2.15% + GST** per successful transaction ([Razorpay Pricing](https://razorpay.com/pricing/)). Exact Subscriptions / UPI AutoPay / International Card MDR and settlement cycle (typically T+1/T+2 post-activation) are confirmed per merchant agreement post-KYC.

---

## 4. Cashfree vs. Razorpay — India Domestic UPI Comparison

| Criterion                         | Cashfree (Domestic UPI AutoPay)                                                                | Razorpay (Domestic UPI AutoPay)                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **Indian merchant eligibility**   | Individual, Sole Prop, LLP, Pvt Ltd (KYC + website review)                                     | Individual, Sole Prop, LLP, Pvt Ltd (KYC + strict website review)                           |
| **Individual onboarding**         | Supported (PAN, Aadhaar/OVD, personal bank)                                                    | Supported (PAN, Aadhaar/OVD, personal bank)                                                 |
| **Sole proprietor onboarding**    | Supported (PAN, OVD, bank + Udyam/GSTIN/Shop Act)                                              | Supported (PAN, OVD, bank + Udyam/GSTIN/Shop Act)                                           |
| **SaaS business acceptance**      | Accepted (subject to underwriting & live policy pages)                                         | Accepted (subject to underwriting & live policy pages)                                      |
| **UPI AutoPay product**           | Subscriptions API (`PERIODIC` / `ON_DEMAND`)                                                   | Subscriptions API + Standard Checkout                                                       |
| **Monthly UPI mandates**          | `HIGH` confidence (explicitly supported, INR)                                                  | `HIGH` confidence (explicitly supported, INR)                                               |
| **Annual UPI mandates**           | `UNKNOWN_NEEDS_CONFIRMATION` (Rules page lists `YEAR` interval 1; FAQ omits `yearly`)          | `HIGH` confidence in public docs (`yearly` explicitly listed for UPI AutoPay)               |
| **Other supported frequencies**   | Daily, Weekly, Ad-hoc (FAQ); Fortnightly/Quarterly/Half-yearly in generic plans                | Daily, Weekly, Quarterly, As Presented                                                      |
| **Mandate amount limits**         | ₹15,000 AFA-free (general SaaS); ₹1,00,000 only for specified RBI categories                   | ₹15,000 AFA-free (general SaaS); ₹1,00,000 only for specified RBI categories                |
| **First mandate AFA**             | UPI PIN in UPI app (₹1/auth amount optional auto-refund)                                       | UPI MPIN in UPI app (₹1 or first cycle auth)                                                |
| **Subsequent debit behaviour**    | Auto-debit ≤ ₹15,000; AFA required > ₹15,000                                                   | Auto-debit ≤ ₹15,000; AFA required > ₹15,000                                                |
| **Pre-debit notification**        | Automated (`SUBSCRIPTION_PAYMENT_NOTIFICATION_INITIATED`); ≥24h manual in Controlled mode      | Automated ~24h prior to debit                                                               |
| **Revocation and cancellation**   | Merchant API/dashboard + customer UPI app (`SUBSCRIPTION_STATUS_CHANGED`)                      | Merchant API (`cancel_at_cycle_end`) + customer UPI app (`subscription.cancelled`/`paused`) |
| **Failed-payment handling**       | API docs: `1 + 3` retries (`4` total, ≥1h apart) for temp failures; marketing claims 9 retries | Automated smart retries (`pending` → `halted`)                                              |
| **Refund support**                | Refund API + `SUBSCRIPTION_REFUND_STATUS` webhook                                              | Payments Refund API against `payment_id`                                                    |
| **Webhook coverage**              | `SUBSCRIPTION_*` events; `x-webhook-signature` on raw body                                     | `subscription.*` events; `X-Razorpay-Signature` HMAC-SHA256 on raw body                     |
| **Settlement and reconciliation** | Merchant-specific cycle to verified Indian bank account                                        | Merchant-specific cycle (often T+1/custom) to verified Indian bank account                  |
| **Sandbox**                       | Test environment available; Subscriptions must be enabled                                      | Test Mode available; UPI AutoPay must be requested                                          |
| **Production activation**         | KYC + website check + Subscriptions enablement                                                 | KYC + strict website check + explicit UPI AutoPay activation                                |
| **Merchant-specific approval**    | Required (unverified for Nimphy)                                                               | Required (unverified for Nimphy)                                                            |
| **Published pricing**             | Custom / dashboard post-KYC (no universal public Subscriptions rate card)                      | ₹0 setup/AMC; ~2.0%–2.15% + GST baseline; Subscriptions MDR post-KYC                        |
| **Unresolved restrictions**       | Annual UPI AutoPay discrepancy; `1+3` vs 9 retry discrepancy; Dynamic QR confirmation          | Explicit UPI AutoPay enablement gate; no mid-cycle subscription edits                       |

---

## 5. PayPal Subscriptions — Indian Merchant Eligibility

### 5.1 Verification of Critical Preliminary Questions

1. **Select-partner / BN-code restriction:** **Confirmed as a real restriction for partner/platform flows.** PayPal's Subscriptions API documentation states that certain partner/marketplace subscription onboarding flows (e.g., using `PayPal-Auth-Assertion`) are restricted to **select partners only** and require a **Build Notation (BN) code** from a PayPal account manager ([PayPal Subscriptions API Docs](https://developer.paypal.com/subscriptions/about), [PayPal Subscriptions v1 Reference](https://developer.paypal.com/api/subscriptions/v1)). Whether a direct first-party Indian SaaS merchant can obtain live production Subscriptions API access without partner status or special underwriting **requires direct PayPal confirmation**.
2. **INR non-support:** **Confirmed.** Indian Rupees (`INR`) are **not supported** in the PayPal Subscriptions REST API.
3. **Domestic Indian payments restriction:** **Confirmed.** PayPal discontinued domestic INR payment processing inside India; PayPal India Business accounts process **international cross-border export receipts only** ([PayPal India User Agreement](https://www.paypal.com/in/legalhub/paypal/useragreement-full)).

### 5.2 Indian Merchant Onboarding, Cross-Border Compliance & Fee Qualifications

- **Entity & KYC:** PayPal India supports Business Accounts for Individuals (freelancers/consultants using personal PAN) and Sole Proprietorships (using proprietor PAN + business proof), verified via DigiLocker/Aadhaar, OVD, and Video KYC + linked Indian bank account.
- **IEC (Import Export Code):** Generally **not** required for digital services/software exports (required for physical goods), though CA confirmation is recommended.
- **RBI Purpose Code:** Mandatory before withdrawing funds to an Indian bank account. **No purpose code is selected for Nimphy in this step.** Candidate codes must **not** be guessed or hardcoded; Nimphy's exact RBI Purpose Code must be matched to the actual commercial service and payment nature by a qualified Chartered Accountant, authorized dealer bank, or PayPal India.
- **FIRA (Foreign Inward Remittance Advice):** PayPal India issues automated weekly/monthly digital FIRAs for export-of-services GST/income-tax compliance.
- **Published Fee Structure & Qualifications:**
  - PayPal India's Merchant Fees page (`https://www.paypal.com/in/webapps/mpp/merchant-fees`) states **Last Updated: March 28, 2024**.
  - These published components are preserved strictly as **historical/publicly listed evidence** and **require current written confirmation** from PayPal India before commercial modeling (`STEP-027`):
    1. **Percentage transaction fee:** `4.40%` (historical/publicly listed international commercial receiving rate for India).
    2. **Fixed fee by currency:** e.g., `$0.30` USD, `€0.35` EUR, `0.30` AUD (varies by currency received).
    3. **Currency conversion fee / spread:** Applied when foreign-currency receipts are converted to INR (historical/public schedules indicate a markup above base exchange rate; exact current spread requires confirmation).
    4. **Applicable taxes:** Local GST (`18%`) levied on PayPal's service fees in India.
    5. **Settlement and withdrawal costs:** Auto-sweep/withdrawal to linked Indian bank account in INR; exact net cost depends on currency, ticket size, and current fee schedule.
  - **Do NOT assume or state `7–9%` as a guaranteed current all-in fee.** Actual effective all-in fees must be confirmed in writing by PayPal India and verified against current fee schedules.

### 5.3 PayPal Sub-Verdicts

| Dimension                                      | Verdict                      | Evidence & Confidence                                                                                                                                |
| ---------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **General Indian merchant onboarding**         | `CONDITIONALLY_ELIGIBLE`     | `HIGH` — PayPal India Business Account supports Individual/Sole Proprietor KYC + PAN + bank.                                                         |
| **International payment acceptance (non-INR)** | `CONDITIONALLY_ELIGIBLE`     | `HIGH` — Cross-border exports in USD/EUR/etc. supported post-KYC and Purpose Code setup.                                                             |
| **Domestic Indian payments / INR**             | `NOT_ELIGIBLE`               | `HIGH` — PayPal India does not support domestic INR processing; Subscriptions API does not support INR.                                              |
| **PayPal Subscriptions dashboard**             | `UNKNOWN_NEEDS_CONFIRMATION` | `MEDIUM` — Account-level feature availability for India Business Individual requires account verification.                                           |
| **Subscriptions REST API sandbox**             | `UNKNOWN_NEEDS_CONFIRMATION` | `MEDIUM` — Existing `STEP-025` Orders v2 sandbox credentials do not prove Subscriptions API production or even live India-account parity.            |
| **Subscriptions REST API production access**   | `UNKNOWN_NEEDS_CONFIRMATION` | `MEDIUM` — Must confirm whether ordinary Indian SaaS merchant is approved without select-partner / BN-code status.                                   |
| **Monthly & annual billing (USD/EUR)**         | `CONDITIONALLY_ELIGIBLE`     | `HIGH` (API capability) / `UNVERIFIED` (account access) — `/v1/billing/plans` supports monthly and annual intervals in supported foreign currencies. |

---

## 6. International Recurring-Card Candidates — Side-by-Side Comparison

Rather than automatically selecting PayPal as the sole international provider, Nimphy evaluates all three publicly documented international recurring-card candidates conditionally:

| Dimension                                | Cashfree International Payments / Subscriptions                                                                                                                           | Razorpay International Payments / Subscriptions                                                        | PayPal Subscriptions REST API                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| **Public payment acceptance**            | `140+` currencies via International Payment Gateway / Pay Native; international Visa/Mastercard                                                                           | `100+` currencies via International Payments; Visa, Mastercard, Amex (Diners/Discover via support)     | Cross-border international PayPal & card checkout (no domestic India INR)                     |
| **Recurring billing support**            | `CONDITIONALLY_ELIGIBLE` — Subscriptions supports Standing Instructions (SI) on Indian & international cards                                                              | `CONDITIONALLY_ELIGIBLE` — Subscriptions supports recurring international card mandates (tokenised SI) | `CONDITIONALLY_ELIGIBLE` (API) / `UNKNOWN_NEEDS_CONFIRMATION` (India SaaS prod access)        |
| **Specific subscription API path**       | `POST /pg/plans` + `POST /pg/subscriptions` (Card SI); separate from IPG / Pay Native one-time gateway path                                                               | `POST /v1/plans` + `POST /v1/subscriptions` + Standard Checkout                                        | `POST /v1/catalogs/products` + `POST /v1/billing/plans` + `POST /v1/billing/subscriptions`    |
| **Customer billing currencies**          | Requires written confirmation whether Subscriptions Card SI supports multi-currency billing or INR-charged international cards (do not conflate with IPG 140+ currencies) | Supports passing supported foreign currency codes (e.g., USD, EUR, GBP) in Plan creation               | Supports major foreign currencies (`USD`, `EUR`, `GBP`, etc.); **`INR` is NOT supported**     |
| **Merchant settlement currency**         | `INR` (settled to verified Indian bank account with e-FIRS/FIRS)                                                                                                          | `INR` (settled to verified Indian bank account)                                                        | `INR` (auto-sweep to linked Indian bank account; digital FIRA issued)                         |
| **Account activation & underwriting**    | KYC + website policies + separate International & Subscriptions underwriting                                                                                              | KYC + strict website policies + explicit International Payments & recurring card activation            | PayPal India Business KYC + RBI Purpose Code + Subscriptions API underwriting / BN-code check |
| **Account-specific production approval** | `UNKNOWN_NEEDS_CONFIRMATION` (unverified for Nimphy)                                                                                                                      | `UNKNOWN_NEEDS_CONFIRMATION` (unverified for Nimphy)                                                   | `UNKNOWN_NEEDS_CONFIRMATION` (unverified for Nimphy)                                          |

---

## 7. Current RBI and NPCI Regulatory Requirements (2026)

- **Authoritative Sources:**
  - **Reserve Bank of India (RBI)** — _Digital Payments – E-mandate Framework, 2026_ ([FS_Notification.aspx?Id=13374&Mode=0&fn=9](https://rbi.org.in/scripts/FS_Notification.aspx?Id=13374&Mode=0&fn=9)), **published April 21, 2026**, **effective April 21, 2026** (effective immediately).
  - **National Payments Corporation of India (NPCI)** — _UPI AutoPay Product Overview & Operating Guidelines_ ([npci.org.in](https://www.npci.org.in/what-we-do/upi-autopay/product-overview)).

### Core Regulatory Rules (`Id=13374`, 2026)

1. **Scope & Applicability:** Applies to all Payment System Providers and Payment System Participants processing recurring transactions (domestic and cross-border) using **cards, Prepaid Payment Instruments (PPIs), and UPI**.
2. **Repeal of Prior Instructions:** Explicitly **repeals and consolidates** previous circular instructions (2019–2024) governing e-mandates for recurring transactions into a single master framework.
3. **First Transaction & Registration AFA:** One-time e-mandate registration and the **first recurring transaction** require Additional Factor of Authentication (AFA).
4. **₹15,000 No-AFA Threshold:** Subsequent recurring transactions **up to ₹15,000** may be processed without additional AFA; transactions above ₹15,000 require AFA for that cycle.
5. **Specified ₹1 Lakh Exceptions:** The enhanced **₹1,00,000** no-AFA limit applies **only** to specified categories (mutual fund subscriptions, insurance premiums, and credit card bill payments). **Nimphy (ordinary SaaS) does NOT qualify for the ₹1 lakh exception** and is governed by the **₹15,000** threshold.
6. **24-Hour Pre-Transaction Notification:** Customers must receive a pre-transaction notification **at least 24 hours before** each scheduled debit (specifying merchant name, amount, date/time, mandate reference, and opt-out/modification/withdrawal capability).

### Allocation of Responsibilities: Regulated Participants vs. Merchant (Nimphy)

| Obligation / Control                            | Responsible Regulated Participant (Issuer / PSP / Acquirer)                                                                             | Merchant-Level Implementation Responsibility (Nimphy)                                                                                                                |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Mandate registration & AFA validation**       | **Issuer** (bank/non-bank maintaining customer account) & **PSP/Acquirer** execute AFA (e.g., UPI PIN / 3DS) and store mandate validity | Initiate compliant subscription/mandate creation via PSP API; never bypass or simulate AFA                                                                           |
| **≥24-hour pre-transaction notification (PDN)** | **Issuer** (and/or PSP dispatching via scheme rails) sends mandatory 24h advance notice to customer                                     | Trigger PDN via API if using manual/controlled mode (e.g., Cashfree Controlled Charging); track `pre_debit_notification_sent_at` from PSP webhooks for observability |
| **₹15,000 no-AFA / >₹15,000 AFA enforcement**   | **Issuer / PSP / Acquirer** enforce transaction-level AFA limits on the rail                                                            | Design INR plan pricing & renewal UX (`STEP-027`) around the ₹15,000 AFA boundary; handle AFA-pending renewal states cleanly                                         |
| **Customer modification, pause & revocation**   | **Issuer / UPI App / PSP** provide customer-facing modify/withdraw/revoke controls anytime                                              | Consume PSP revocation/pause webhooks (`SUSPENDED_OR_REVOKED`, `PAUSED`) idempotently and update entitlement state                                                   |
| **Merchant compliance oversight**               | **Acquirer** is explicitly mandated to ensure compliance by onboarded merchants                                                         | Maintain accurate website disclosures (Pricing, ToS, Privacy, Refund/Cancellation, Contact) and audit trails (`OQ-011`)                                              |

---

## 8. Global Subscription Architecture Compatibility & `STEP-028`/`STEP-029` Implications

Nimphy's existing `@nimphy/payments` architecture (`SubscriptionProviderPort`, `PlanCatalogEntry`, `SubscriptionSnapshot`) is **already well-aligned** with a split-provider model:

- `SubscriptionProviderPort` exposes `providerKey` and `supportedCurrencies: readonly CurrencyCode[]`, allowing India UPI AutoPay (`['INR']`) and international recurring providers (`['USD', 'EUR', ...]` or Cashfree/Razorpay international cards) to coexist without leaking provider IDs into `@nimphy/domain`.
- **Implications for `STEP-028` (Domain & Persistence):**
  - Keep `subscriptions.status`, `recurring_payments.status`, and `settlement_records.status` strictly independent (customer access follows verified subscription/payment state, never bank settlement).
  - Model `pre_debit_notification_sent_at` / notification state on `recurring_payments` or `subscriptions` for RBI 24h PDN observability.
- **Implications for `STEP-029` (Provider Contracts & Hardening):**
  - Maintain separate fake adapters for India UPI AutoPay (simulating mandate auth, 24h PDN, ₹15,000 AFA boundary, customer UPI-app pause/revoke, and `1+3` / smart retry exhaustion) and International Subscriptions (PayPal / international card SI, fail-closed currency guards).
  - Keep provider-specific plan/product mapping (`PlanKey` + `CurrencyCode` → external PSP `plan_id`) in adapter configuration, **never** in `BASE_PLAN_CATALOG` (`packages/payments/src/subscriptions/plan-catalog.ts`).

---

## 9. Provider Eligibility Verdicts Summary

| Provider & Rail                              | Scope                                                       | Verdict                                                 | Account-Specific Production Approval | Notes & Open Blockers                                                                                                    |
| -------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| **Cashfree — Domestic UPI AutoPay**          | India `INR` (Monthly)                                       | `CONDITIONALLY_ELIGIBLE`                                | `UNKNOWN_NEEDS_CONFIRMATION`         | KYC + website policies + Subscriptions enablement + `1+3` vs 9 retry confirmation                                        |
| **Cashfree — Domestic UPI AutoPay**          | India `INR` (Annual)                                        | `UNKNOWN_NEEDS_CONFIRMATION`                            | `UNKNOWN_NEEDS_CONFIRMATION`         | Rules page lists `YEAR` interval 1; FAQ omits `yearly`                                                                   |
| **Cashfree — International Recurring Cards** | International Card SI                                       | `CONDITIONALLY_ELIGIBLE`                                | `UNKNOWN_NEEDS_CONFIRMATION`         | Must confirm subscription method, billing currencies (vs IPG 140+), INR settlement, SaaS eligibility & card restrictions |
| **Razorpay — Domestic UPI AutoPay**          | India `INR` (Monthly & Annual)                              | `CONDITIONALLY_ELIGIBLE`                                | `UNKNOWN_NEEDS_CONFIRMATION`         | `yearly` explicitly documented; Dynamic QR supported; UPI AutoPay not enabled by default                                 |
| **Razorpay — International Recurring Cards** | International Card SI (`100+` currencies, `INR` settlement) | `CONDITIONALLY_ELIGIBLE`                                | `UNKNOWN_NEEDS_CONFIRMATION`         | Requires explicit International Payments & recurring card activation + banking partner underwriting                      |
| **PayPal India — Domestic / INR**            | India `INR` / Domestic                                      | `NOT_ELIGIBLE`                                          | `NOT_ELIGIBLE`                       | PayPal India does not process domestic INR; Subscriptions API does not support `INR`                                     |
| **PayPal — International Subscriptions**     | Non-`INR` Cross-Border Exports                              | `CONDITIONALLY_ELIGIBLE` / `UNKNOWN_NEEDS_CONFIRMATION` | `UNKNOWN_NEEDS_CONFIRMATION`         | Select-partner / BN-code check, current fee schedule confirmation, CA-verified Purpose Code                              |

---

## 10. Provider Outreach Drafts (DO NOT SEND — Ready for Owner Review)

### Draft A — Cashfree / Razorpay (Domestic UPI AutoPay & International Recurring Cards)

> **Subject:** Merchant Onboarding, UPI AutoPay & International Recurring Card Eligibility — Nimphy (Subscription SaaS)
>
> Hello [Cashfree / Razorpay] Onboarding & Merchant Support Team,
>
> We are preparing to onboard **Nimphy**, a B2C/prosumer publishing-intelligence SaaS web application (`Free`, `Creator`, and `Publisher` subscription tiers; recurring subscriptions only, no one-time purchases). Before submitting our KYC and integrating your Subscriptions API, could you please confirm the following in writing?
>
> 1. **Entity & Category Eligibility:** Can an India-based **Individual / Freelancer** or **Sole Proprietorship** onboard Nimphy as a recurring subscription SaaS merchant in the publishing-intelligence / software category?
> 2. **KYC & Website Requirements:** What exact KYC, bank account, and business-existence documents (e.g., PAN, Aadhaar, Udyam, GSTIN) and live website policy pages (Terms, Privacy, Refund/Cancellation, Pricing, Contact) are required for production activation?
> 3. **UPI AutoPay Enablement:** Is **UPI AutoPay** available and enabled for this merchant category in both Test/Sandbox and Live Production, or does it require separate underwriting/activation?
> 4. **Explicit Monthly & Annual UPI AutoPay Confirmation:** Please confirm explicitly—specifically for **UPI AutoPay mandates** (not generic card/eNACH subscriptions)—whether **both Monthly and Annual (Yearly)** recurring UPI AutoPay mandates are supported in production, and list the exact accepted `frequency` / `interval_type` values. _(For Cashfree: please clarify the discrepancy between `YEAR` interval `1` on the UPI AutoPay Rules page and the Subscription FAQ listing only daily, weekly, monthly, and ad-hoc for UPI.)_
> 5. **Mandate Limits & AFA:** Confirm the maximum UPI AutoPay mandate ceiling for SaaS (₹15,000 AFA-free threshold and behavior for annual plans > ₹15,000).
> 6. **Pre-Debit Notification & Retries:** Confirm how 24-hour RBI pre-debit notifications are dispatched, and confirm the exact automated failed-debit retry count/schedule _(for Cashfree: clarify the `1+3` / 4-attempt hourly policy in UPI AutoPay docs vs. the 9-retry marketing claim)_ and whether it is configurable.
> 7. **International Recurring Cards:** Confirm whether **international recurring-card subscriptions** are available for our SaaS category, the exact **integration route/method** (Subscriptions Card SI vs. International Payment Gateway), **accepted billing currencies**, **INR settlement** terms, account activation steps, and any card/3DS restrictions.
> 8. **Commercial Terms & Sandbox Parity:** Share applicable UPI AutoPay and international card MDR/fees, settlement cycle, Dynamic QR support for UPI AutoPay, and any functional differences between Sandbox/Test Mode and Production.
>
> Thank you,\
> [Owner Name] — Nimphy

### Draft B — PayPal India (Subscriptions REST API Eligibility & Current Fees)

> **Subject:** PayPal India Business Account, Subscriptions REST API & Fee Confirmation — Nimphy (Export SaaS)
>
> Hello PayPal India Merchant Support / Partner Team,
>
> We are evaluating **PayPal Subscriptions REST API (`/v1/catalogs/products`, `/v1/billing/plans`, `/v1/billing/subscriptions`)** for **Nimphy**, an India-based publishing-intelligence SaaS serving international customers outside India on Monthly and Annual plans (in non-INR currencies; domestic Indian customers will use a separate domestic INR provider).
>
> Before completing onboarding, could you please confirm in writing:
>
> 1. **Merchant & API Eligibility:** Can an **ordinary India-based Business Individual or Sole Proprietor** SaaS merchant obtain **live production access** to the PayPal Subscriptions REST API, or is **select-partner status** required?
> 2. **BN Code Requirement:** Is a **Build Notation (BN) code** mandatory for direct first-party Indian SaaS merchants using the Subscriptions REST API, and if so, who issues/approves it?
> 3. **Currencies & Geography:** Confirm supported billing currencies for Indian sellers (e.g., USD, EUR, GBP), confirm that **INR is not supported** for Subscriptions, and list any buyer-country restrictions.
> 4. **Monthly & Annual Plans:** Confirm that both Monthly and Annual billing cycles are supported for approved Indian merchants.
> 5. **KYC, Purpose Code & Compliance:** Confirm required KYC/PAN/bank documents, applicable **RBI Purpose Code** selection rules for our SaaS export service, and FIRA issuance.
> 6. **Sandbox vs. Production:** Confirm whether Sandbox Subscriptions access is separate from Production underwriting/approval.
> 7. **Current Fees & FX:** Confirm current cross-border percentage fees, fixed fees by currency, currency conversion spreads, applicable GST, and INR withdrawal/settlement costs (noting the public India merchant-fee page is dated March 28, 2024).
>
> Thank you,\
> [Owner Name] — Nimphy

---

## 11. Owner Input & Onboarding Checklist

| Item                                                                                     | Status                               | Notes                                                            |
| ---------------------------------------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------- |
| Approved commercial model (`Free`, `Creator`, `Publisher`; subscription-only)            | `KNOWN_FROM_REPOSITORY`              | `ADR-028` Accepted (2026-12-21).                                 |
| Architecture & `SubscriptionProviderPort` readiness                                      | `KNOWN_FROM_REPOSITORY`              | `STEP-025` implemented (`packages/payments/src/subscriptions/`). |
| Intended legal entity type (Individual vs. Sole Prop vs. Pvt Ltd)                        | `OWNER_DECISION_REQUIRED`            | Must be decided before KYC submission.                           |
| Business registration status (Udyam / Shop Act / GSTIN)                                  | `OWNER_DECISION_REQUIRED`            | Determines Sole Prop vs. Individual KYC path.                    |
| PAN & business bank account availability (do NOT store numbers in repo)                  | `OWNER_DECISION_REQUIRED`            | Required for all Indian PSPs & PayPal India.                     |
| Live production website, Pricing, ToS, Privacy, Refund/Cancellation, Contact pages       | `OWNER_DECISION_REQUIRED`            | Mandatory for Razorpay/Cashfree live activation.                 |
| Business description, expected ticket sizes, billing currencies & geographies            | `OWNER_DECISION_REQUIRED`            | Needed for underwriting & `STEP-027` (`OQ-015`).                 |
| Razorpay / Cashfree UPI AutoPay & international recurring-card confirmation              | `PROVIDER_CONFIRMATION_REQUIRED`     | Send Draft A after entity/website readiness.                     |
| PayPal India Subscriptions REST API, BN-code & current fee confirmation                  | `PROVIDER_CONFIRMATION_REQUIRED`     | Send Draft B; compare against Razorpay/Cashfree Intl & MoR.      |
| GST applicability, RBI Purpose Code, IEC & statutory data retention (`OQ-009`, `OQ-011`) | `LEGAL_OR_TAX_CONFIRMATION_REQUIRED` | Confirm with Chartered Accountant / authorized dealer bank.      |

---

## 12. Final Provider Recommendation & Decision Matrix

| Decision                     | Recommendation                                                                                                                                                                           | Evidence                                                                                                                                                    | Confidence                                          | Unresolved Blocker                                                                                  |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **Domestic INR UPI AutoPay** | **Razorpay Domestic UPI (Primary)**; **Cashfree Domestic UPI (Secondary)**                                                                                                               | Razorpay explicitly documents `yearly` + `monthly` UPI AutoPay & Dynamic QR; Cashfree has annual UPI AutoPay doc discrepancy & `1+3` vs 9 retry discrepancy | `MEDIUM` (public docs verified; account unverified) | Owner KYC, live website policies, explicit UPI AutoPay enablement, Cashfree annual UPI confirmation |
| **International Recurring**  | **Evaluate all three conditionally:** **PayPal Subscriptions**, **Razorpay International Recurring Cards**, **Cashfree International Recurring Cards** (plus **MoR** fallback if denied) | All three publicly document international recurring capabilities; none has account-specific production approval for Nimphy yet                              | `MEDIUM`                                            | Written provider confirmations (Draft A & Draft B); `STEP-027` currency/pricing decisions           |
| **Billing Currencies**       | Owner-reserved (`STEP-027` / `OQ-015`); split architecture supports `INR` domestically and foreign currencies internationally                                                            | UPI AutoPay is `INR`-only; PayPal Subscriptions rejects `INR`; Razorpay/Cashfree intl settle in `INR`                                                       | `HIGH` (technical split) / `OPEN` (commercial)      | `STEP-027` (`OQ-015`) owner currency & pricing approval                                             |
| **ADR-027 Status**           | Remain **`Proposed`** (do NOT mark `Accepted`)                                                                                                                                           | Owner decisions (`OQ-015`–`OQ-017`) and external confirmations (`OQ-018`) remain open                                                                       | `HIGH`                                              | `STEP-026` external confirmations & `STEP-027` ratification                                         |

---

## 13. Authoritative Sources (Accessed `2026-12-22`)

| Source                              | Exact URL                                                                    | Page Title                                     | Publisher                                     | Pub / Update Date                              | Access Date  | Documented Conclusion                                                                                                                                                                                               | Remaining Uncertainty                                                        |
| ----------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------- | --------------------------------------------- | ---------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **RBI 2026 E-Mandate Framework**    | `https://rbi.org.in/scripts/FS_Notification.aspx?Id=13374&Mode=0&fn=9`       | _Digital Payments – E-mandate Framework, 2026_ | Reserve Bank of India (RBI)                   | Published `2026-04-21`; Effective `2026-04-21` | `2026-12-22` | Repeals/consolidates 2019–2024 e-mandate circulars; applies to cards/PPI/UPI; first-tx AFA; ≥24h PDN by issuer; ₹15,000 no-AFA threshold (₹1 lakh limited to MF/Insurance/CC); acquirer ensures merchant compliance | Account-specific PSP implementation of AFA/PDN flows                         |
| **NPCI UPI AutoPay**                | `https://www.npci.org.in/what-we-do/upi-autopay/product-overview`            | _UPI AutoPay Product Overview_                 | National Payments Corporation of India (NPCI) | Not published                                  | `2026-12-22` | Defines NPCI UPI AutoPay mandate lifecycle, frequencies, and customer app pause/revoke controls                                                                                                                     | PSP-specific underwriting & feature gating                                   |
| **Cashfree Subscriptions Intro**    | `https://www.cashfree.com/docs/payments/subscription/introduction`           | _Subscriptions Introduction / Overview_        | Cashfree Payments                             | Not published                                  | `2026-12-22` | Documents Indian entity KYC, `PERIODIC`/`ON_DEMAND` plans, and Standing Instructions on Indian & international cards (Visa/Mastercard)                                                                              | Nimphy underwriting, exact international card currencies & SaaS restrictions |
| **Cashfree UPI AutoPay Rules**      | `https://www.cashfree.com/docs/payments/subscription/upi-autopay`            | _UPI AutoPay Rules and Limits_                 | Cashfree Payments                             | Not published                                  | `2026-12-22` | Documents `YEAR` interval `1`, 24h PDN (7 attempts total), `1+3` (4 total, ≥1h apart) retries for eligible temp failures, no retries for revoked/broken mandates or regulatory blocks                               | Reconciliation with FAQ omitting `yearly` and marketing 9-retry claim        |
| **Cashfree Subscription FAQ**       | `https://www.cashfree.com/docs/payments/subscription/faq`                    | _Subscriptions FAQ_                            | Cashfree Payments                             | Not published                                  | `2026-12-22` | Lists UPI AutoPay frequencies as `daily`, `weekly`, `monthly`, and `ad-hoc`, omitting `yearly`                                                                                                                      | Written confirmation required for annual UPI AutoPay                         |
| **Cashfree International Payments** | `https://www.cashfree.com/docs/payments/international-payments`              | _International Payments_                       | Cashfree Payments                             | Not published                                  | `2026-12-22` | Documents `140+` currencies, Pay Native DCC, and INR settlement with e-FIRS                                                                                                                                         | Whether IPG 140+ currency path is unified with Subscriptions Card SI         |
| **Razorpay Subscriptions**          | `https://razorpay.com/docs/payments/subscriptions`                           | _Subscriptions Documentation_                  | Razorpay                                      | Not published                                  | `2026-12-22` | Documents entity KYC, strict live website policy review, and `POST /v1/plans` + `POST /v1/subscriptions`                                                                                                            | Nimphy account underwriting & approval SLA                                   |
| **Razorpay Supported Methods**      | `https://razorpay.com/docs/payments/subscriptions/supported-payment-methods` | _Supported Payment Methods (Subscriptions)_    | Razorpay                                      | Not published                                  | `2026-12-22` | Documents `yearly`/`monthly` UPI AutoPay, Dynamic QR, ~24h PDN, smart retries, non-default UPI AutoPay enablement, and international recurring cards (`100+` currencies, INR settlement)                            | Explicit Test & Live UPI AutoPay and International Payments enablement       |
| **Razorpay Pricing**                | `https://razorpay.com/pricing/`                                              | _Razorpay Pricing_                             | Razorpay                                      | Not published                                  | `2026-12-22` | Documents ₹0 setup/AMC and baseline domestic gateway rate (~2.0%–2.15% + GST)                                                                                                                                       | Exact Subscriptions / UPI AutoPay / International Card MDR post-KYC          |
| **PayPal Subscriptions Overview**   | `https://developer.paypal.com/subscriptions/about`                           | _Subscriptions Overview_                       | PayPal                                        | Not published                                  | `2026-12-22` | Documents Subscriptions REST API, INR non-support, and select-partner / BN-code restrictions on partner flows                                                                                                       | Direct India SaaS merchant production approval                               |
| **PayPal Subscriptions v1 API**     | `https://developer.paypal.com/api/subscriptions/v1`                          | _Subscriptions REST API v1_                    | PayPal                                        | Not published                                  | `2026-12-22` | Documents `/v1/catalogs/products`, `/v1/billing/plans`, `/v1/billing/subscriptions`                                                                                                                                 | Production access vs. Orders v2 sandbox credentials                          |
| **PayPal India User Agreement**     | `https://www.paypal.com/in/legalhub/paypal/useragreement-full`               | _PayPal User Agreement (India)_                | PayPal India                                  | Not published                                  | `2026-12-22` | Confirms India accounts process international cross-border exports only (no domestic INR)                                                                                                                           | Account-specific underwriting & Purpose Code assignment                      |
| **PayPal India Merchant Fees**      | `https://www.paypal.com/in/webapps/mpp/merchant-fees`                        | _PayPal Merchant Fees (India)_                 | PayPal India                                  | Last Updated `2024-03-28`                      | `2026-12-22` | Historical/publicly listed 4.40% + fixed currency fee + conversion spread + GST + withdrawal rules                                                                                                                  | Requires current written confirmation from PayPal India                      |
