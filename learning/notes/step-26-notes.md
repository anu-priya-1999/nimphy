# STEP-026 Engineering Notes — Recurring Payments, UPI AutoPay, RBI Rules & Cross-Border Settlement

**Date Accessed:** `2026-12-22`\
**Audience:** Beginner-to-Staff engineers learning how real-world recurring payment infrastructure works in India and internationally.

---

## 1. How Recurring Payments Differ From One-Time Payments

In a one-time payment (like legacy PayPal Orders v2), the customer is present in the browser for every charge. In **recurring subscriptions**, the customer is present **only once** (at signup) to authorize a **mandate** (a standing instruction), and future charges happen asynchronously in the background when the customer is offline.

Because the customer is offline during renewals, recurring systems require:

1. **Mandate Authorization (First AFA):** Strong customer authentication at signup.
2. **Pre-Debit Notification (PDN):** Advance warning before charging an offline customer (mandatory in India).
3. **Asymmetric State Machines:** Separating the _subscription agreement_ (`ACTIVE`, `PAUSED`, `CANCELLED`) from _individual cycle payments_ (`PENDING`, `SUCCESSFUL`, `FAILED`) and _bank settlement_ (`SETTLED`).
4. **Webhooks & Reconciliation:** Because renewals happen asynchronously, webhooks are the primary notification channel, backed by read-only API polling for missed webhooks.

---

## 2. UPI AutoPay Lifecycle (NPCI)

```mermaid
sequenceDiagram
  participant User as Customer (UPI App)
  participant Nimphy as Nimphy Server
  participant PSP as Cashfree / Razorpay
  participant NPCI as NPCI / Issuer Bank

  User->>Nimphy: Select Creator Monthly (INR)
  Nimphy->>PSP: Create Plan + Subscription (TX A -> TX B)
  PSP-->>User: UPI Intent / Dynamic QR
  User->>NPCI: Enter UPI PIN (Initial AFA)
  NPCI-->>PSP: Mandate ACTIVE
  PSP-->>Nimphy: Webhook: ACTIVATED
  Note over PSP,User: >= 24h before next cycle
  NPCI->>User: Pre-Debit Notification (amount, date, opt-out)
  PSP->>NPCI: Trigger Cycle Debit (<= INR 15,000, no PIN)
  NPCI-->>PSP: Debit SUCCESS or FAILED
  PSP-->>Nimphy: Webhook: CHARGED or PAYMENT_FAILED
```

### Key Definitions

- **Mandate:** The customer's cryptographic consent stored with NPCI/their bank allowing a specific merchant to debit up to `max_amount` at a specified frequency (`monthly`, `yearly`, etc.).
- **AFA (Additional Factor of Authentication):** A second verification factor—on UPI, this is the customer's **UPI PIN / MPIN**.
- **PDN (Pre-Debit Notification):** An alert sent by the issuer/PSP **at least 24 hours before** a scheduled recurring debit so the customer can fund their account, pause, or opt out.

---

## 3. RBI Digital Payments – E-mandate Framework, 2026 & NPCI Rules

- **Source:** Reserve Bank of India (RBI), _Digital Payments – E-mandate Framework, 2026_ (`https://rbi.org.in/scripts/FS_Notification.aspx?Id=13374&Mode=0&fn=9`, published & effective **April 21, 2026**, repealing/consolidating 2019–2024 e-mandate circulars), and NPCI UPI AutoPay guidelines (`https://www.npci.org.in/what-we-do/upi-autopay/product-overview`).
- **Scope & Responsibility Split:** Applies to recurring domestic/cross-border transactions via cards, PPIs, and UPI. **Issuers** handle mandate registration, AFA validation, ≥24h pre-transaction/post-transaction notifications, and customer modify/withdraw facilities; **acquirers** ensure compliance by onboarded merchants; **Nimphy** integrates PSP APIs, honors AFA boundaries, tracks PDN/revocation webhooks idempotently, and maintains compliant website disclosures.
- **The ₹15,000 Threshold:**
  - Debits **≤ ₹15,000** execute automatically without fresh AFA after initial mandate registration.
  - Debits **> ₹15,000** require AFA (UPI PIN/OTP) on that cycle.
  - **Common misconception:** The **₹1,00,000** no-AFA limit applies **only** to Mutual Funds, Insurance Premiums, and Credit Card bills—**not** SaaS subscriptions like Nimphy.
- **Customer Control:** Customers can pause, modify, or revoke any UPI AutoPay mandate directly inside their UPI app (e.g., GPay, PhonePe, Paytm) at any time without visiting Nimphy. Nimphy learns about this only via PSP webhooks or status polling.

---

## 4. Subscription APIs vs. Recurring Payment APIs & Sandbox vs. Production

- **Subscription APIs** (e.g., Razorpay Subscriptions, PayPal Subscriptions, Cashfree `PERIODIC`) manage the calendar schedule, cycles, and retries for you.
- **Recurring / On-Demand APIs** (e.g., Cashfree `ON_DEMAND` or Razorpay `as_presented` tokens) only store the mandate; _your_ backend schedules and triggers each charge.
- **Sandbox ≠ Production:**
  - In **Sandbox / Test Mode**, you can test API payloads with test keys (`success@razorpay`, compressed PayPal billing cycles).
  - In **Production**, you must pass **Merchant KYC** (PAN, Aadhaar/OVD, bank proof, Udyam/GSTIN if Sole Prop), **Website Policy Review** (live `https://` site with Pricing, Terms, Privacy, Refund/Cancellation, Contact), and **Feature Underwriting** (e.g., Razorpay UPI AutoPay is **not enabled by default**; PayPal Subscriptions may require partner/BN-code approval).

---

## 5. International Recurring Candidates & Cross-Border Settlement Rules

- **Three Conditional Candidates:** Do not assume PayPal is the sole international provider. **Cashfree** (Subscriptions Card SI on international Visa/Mastercard; separate from IPG 140+ currencies/Pay Native), **Razorpay** (tokenised international Visa/Mastercard/Amex across 100+ currencies, INR settlement), and **PayPal Subscriptions REST API** are all evaluated conditionally pending account-specific underwriting.
- **PayPal India — No Domestic INR:** PayPal India discontinued domestic INR processing (`https://www.paypal.com/in/legalhub/paypal/useragreement-full`), and the PayPal Subscriptions REST API (`https://developer.paypal.com/subscriptions/about`) does **not** support `INR`.
- **RBI Purpose Code & FIRA:** Indian merchants receiving foreign currency via PayPal must declare an **RBI Purpose Code** before withdrawing funds. **No code is selected here**—a qualified CA, authorized dealer bank, or PayPal must match the code to Nimphy's actual commercial service. PayPal issues weekly/monthly digital **FIRA** as export proof.
- **Published Fee Qualifications:** PayPal India's Merchant Fees page (`https://www.paypal.com/in/webapps/mpp/merchant-fees`, **Last Updated: March 28, 2024**) lists historical/publicly listed components: percentage transaction fee (`4.40%`), fixed fee by currency (e.g., `$0.30` USD, `€0.35` EUR), currency conversion spread, `18%` GST on fees, and INR withdrawal/settlement rules. These require current written confirmation—do not treat `7–9%` as a guaranteed current all-in fee.

---

## 6. Real-World Payment Failure Scenarios

1. **Silent UPI App Revocation:** Customer cancels their mandate inside PhonePe. Nimphy's database still thinks the subscription is `ACTIVE` until the `subscription.cancelled` / `SUBSCRIPTION_STATUS_CHANGED` webhook arrives (or polling detects it).
2. **Insufficient Balance & Retry Exhaustion:** Cycle debit fails (`INSUFFICIENT_FUNDS`). Cashfree's UPI AutoPay developer docs specify `1 + 3` (`4` total attempts, ≥1 hour apart) for eligible temporary customer-side failures—and **no retries** for broken/revoked mandates or regulatory/banking blocks (marketing 9-retry claim is unreconciled); Razorpay runs smart retries. If all fail, the subscription moves to `ON_HOLD` / `halted` (`PAST_DUE` → `GRACE_PERIOD` → `EXPIRED` in Nimphy).
3. **Annual Plan > ₹15,000:** If an annual INR plan exceeds ₹15,000, the renewal cannot auto-debit silently—it requires customer AFA approval for that cycle.
4. **Documentation vs. Reality Mismatch:** Cashfree's `upi-autopay` Rules page lists `YEAR` interval `1`, while its Subscription FAQ lists UPI frequencies as `daily`, `weekly`, `monthly`, and `ad-hoc` (omitting `yearly`). Relying on generic docs without written confirmation risks launching an annual plan that fails in production.

---

## 7. Sources Accessed (`2026-12-22`)

- RBI _Digital Payments – E-mandate Framework, 2026_ (`2026-04-21`): `https://rbi.org.in/scripts/FS_Notification.aspx?Id=13374&Mode=0&fn=9`
- NPCI _UPI AutoPay Product Overview_: `https://www.npci.org.in/what-we-do/upi-autopay/product-overview`
- Cashfree _Subscriptions Introduction_, _UPI AutoPay Rules_, _Subscriptions FAQ_, & _International Payments_: `https://www.cashfree.com/docs/payments/subscription/introduction`, `https://www.cashfree.com/docs/payments/subscription/upi-autopay`, `https://www.cashfree.com/docs/payments/subscription/faq`, `https://www.cashfree.com/docs/payments/international-payments`
- Razorpay _Subscriptions_, _Supported Payment Methods_, & _Pricing_: `https://razorpay.com/docs/payments/subscriptions`, `https://razorpay.com/docs/payments/subscriptions/supported-payment-methods`, `https://razorpay.com/pricing/`
- PayPal _Subscriptions Overview_, _v1 API_, _India User Agreement_, & _India Merchant Fees_ (Last Updated `2024-03-28`): `https://developer.paypal.com/subscriptions/about`, `https://developer.paypal.com/api/subscriptions/v1`, `https://www.paypal.com/in/legalhub/paypal/useragreement-full`, `https://www.paypal.com/in/webapps/mpp/merchant-fees`
