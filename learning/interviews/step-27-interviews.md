# STEP-027 Technical & Product Interview Preparation

> **Note:** Prices, quotas, and lifecycle defaults discussed below are `STEP-027` **proposals pending owner approval** (`OQ-015`–`OQ-017`, `ADR-027`).

---

### Q1 (Product Strategy): Why did Nimphy choose a permanent Free tier with a 10-run/month quota instead of a 14-day card-upfront trial?

**Answer:**

1. **Product Fit:** Publishing decisions happen over weeks. A 14-day timer pressures solo authors, whereas a permanent `Free` tier (`CALCULATE` + `EP-013` Free Dossier Preview) lets them evaluate real book economics risk-free.
2. **UPI AutoPay Friction:** Under India's UPI AutoPay rules, a "free trial with card/mandate upfront" requires a ₹1 authorization debit + immediate mandate setup. Many Indian users abandon checkout or forget to cancel, creating support/refund disputes.
3. **Zero AI Cost Exposure:** By excluding `@nimphy/ai` memo generation and PDF exports from `Free` (`OQ-004`), permanent `Free` incurs near-zero marginal cost.
   _Follow-up:_ What if conversion is too low? _Answer:_ We can introduce a 7-day no-card `Creator` trial later via `subscription_plans` configuration without changing the core architecture.

### Q2 (Unit Economics): Why is task-based AI metering (25 / 100 memos) preferred over raw token-based metering or unlimited AI?

**Answer:**

1. **Margin Protection (`P-08`):** Even at `$20/mo` (`$20 × USD/INR rate` in India), unlimited AI memos would turn heavy users unprofitable. Hard monthly caps bound worst-case variable cost.
2. **Customer Clarity:** Authors understand "25 AI memos per month", not "450,000 input tokens". Internally, Nimphy still enforces per-invocation token/dollar caps (`ai_invocations.cost_micros`) to prevent single-request blowups.
3. **Failure Fairness:** Failed LLM calls, validator rejections on transient retries, and cached reads do not deduct from the user's 25-memo allowance.

### Q3 (Regional Pricing & Currency): How does Nimphy derive INR prices from USD base prices, and what four currencies must the system separate?

**Answer:**
Nimphy proposes USD monthly base prices (`$20/mo` for `Creator`; `$40/mo` for `Publisher`), applies the owner-confirmed 11-month / 8.33% ("1 month free") annual billing rule (`OQ-015-05`: `$220/yr` and `$440/yr`), and derives INR prices dynamically via `INR price = USD price × current USD/INR exchange rate` (`OQ-015-03` **Confirmed**) from an authoritative FX source—prohibiting static INR catalogue prices. Monthly and annual INR customer quotes are calculated independently from their respective USD base prices using a consistent FX snapshot, refreshed at pricing request and before checkout confirmation, with the FX source, rate, timestamp, USD amount, INR amount, and rounding persisted on the quote. At subscription creation, the confirmed INR subscription amount and immutable FX snapshot are persisted in the database and never silently repriced on FX fluctuations.
Architecturally, we separate:

1. **Display currency** (what the user sees: `INR` dynamically derived from USD base in India, or `USD` internationally);
2. **Charge currency** (`INR` on UPI AutoPay; `USD` on International PSPs; `INR` is rejected on PayPal);
3. **Settlement currency** (`INR` settled to Nimphy's Indian bank account);
4. **Accounting currency** (`INR`, with `gross_currency` and `fx_rate` stored in `settlement_records`).

### Q4 (RBI Compliance): Does RBI's ₹15,000 UPI AutoPay limit ban annual plans above ₹15,000?

**Answer:**
No. Under RBI's _Digital Payments – E-mandate Framework, 2026_ (`Id=13374`, effective April 21, 2026), ₹15,000 is the **no-AFA threshold** for ordinary SaaS merchants (the ₹1,00,000 exception applies only to mutual funds, insurance, and credit card bills). Under live USD/INR conversion plus separately calculated applicable taxes, **both** `Creator Annual` (`$220 × rate`) and `Publisher Annual` (`$440 × rate`) may exceed ₹15,000 depending on the exchange rate and final customer debit. RBI permits transactions above ₹15,000 with per-cycle customer AFA after ≥24-hour PDN, whereas individual providers, NPCI, and issuers may impose stricter limits—so annual UPI AutoPay eligibility cannot be claimed without written provider confirmation. Our state machine models AFA-assisted renewals via `RENEWAL_DUE` → `PAST_DUE` (awaiting AFA) → `ACTIVE` or `GRACE_PERIOD`.

### Q5 (Architecture & State Machine): What happens when a user revokes their UPI AutoPay mandate in Google Pay / PhonePe? What gap did `STEP-027` find in `STEP-025`?

**Answer:**
In `STEP-025` ([subscription-state-machine.ts](../../packages/payments/src/subscriptions/subscription-state-machine.ts)), `MANDATE_REVOKED` transitions `ACTIVE` → `SUSPENDED_OR_REVOKED`, which immediately cuts off paid access. However, if the user already paid for the current month/year and simply revoked future auto-debits in their UPI app (with no refund or chargeback), cutting off access immediately is unfair and causes support disputes. `STEP-027` identifies this gap for `STEP-036`: distinguish **external mandate revocation without refund** (transitions to `CANCELLED_AT_PERIOD_END`, retaining access until `current_period_end`) from **verified refund/chargeback** (transitions to `SUSPENDED_OR_REVOKED`, revoking access immediately).

### Q6 (Quota Enforcement): How do you prevent users from bypassing the Free 10-run/month quota via retries or deleting cases?

**Answer:**

1. **Idempotent Retries:** `runCalculationUseCase` checks `findRunByRequestIdentity` **before** `assertCalculationQuotaAllowedUseCase`, so legitimate retries of an already-persisted run return HTTP 200 without consuming a second unit.
2. **Duplicate Submissions:** Unique request-identity hashing prevents duplicate runs.
3. **Case Deletion:** Deleting a case must **not** restore consumed monthly quota; otherwise a user could create a case, run 10 calculations, delete it, and repeat indefinitely. `STEP-035` must count persisted runs in the UTC month (or use a monotonic monthly usage counter) rather than only counting currently active cases.
