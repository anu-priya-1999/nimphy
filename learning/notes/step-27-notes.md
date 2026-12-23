# STEP-027 Engineering & Commercial Notes — Subscription Policy

## 1. Key Distinctions to Remember

1. **Approved / Confirmed vs. Proposed:**
   - **Approved (`ADR-028`) & Confirmed Direction (`OQ-015-03`, `OQ-015-05`):** 3 plans (`Free`, `Creator`, `Publisher`), monthly/annual paid intervals, zero one-time or pay-per-export products, **11-month / 8.33% ("1 month free") annual billing rule (`OQ-015-05`)**, and **dynamic USD-to-INR derivation** (`INR = USD base × latest available USD/INR exchange rate`; static INR catalogue prices prohibited; `OQ-015-03`).
   - **Proposed (`STEP-027`, `Pending`):** USD monthly base prices (`$0`, `$20/mo`, `$40/mo`, with derived `$220/yr` and `$440/yr` at 11×), regional currency routing (`OQ-015-04`), operational FX decisions (FX source, rate freshness & quote validity, INR rounding, outage fallback, and any FX-based repricing of existing subscriptions), quotas (`10`/`100`/`500` runs; `25`/`100` AI memos; `30`/`150` exports), 7-day grace period, and refund rules.
2. **Entitlements vs. Usage Quotas vs. Settlement:**
   - **Entitlements** answer _"Can this tier use capability X?"_ (`resolveSubscriptionEntitlements`).
   - **Usage Quotas** answer _"Has this user exceeded their monthly allowance?"_ (`evaluateCalculationQuotaAccess`).
   - **Settlement** (`settlement_records`) tracks bank payouts and FX reconciliation (`STEP-037`) and **never** gates customer access.

## 2. Proposed Policy Summary Table

| Dimension                      | Free (Proposed)  | Creator (Proposed)       | Publisher (Proposed)     |
| ------------------------------ | ---------------- | ------------------------ | ------------------------ |
| **USD Price (Proposed)**       | $0 (Permanent)   | $20/mo · $220/yr         | $40/mo · $440/yr         |
| **INR Price (Dynamic FX)**     | ₹0 (Permanent)   | `$20 × FX` · `$220 × FX` | `$40 × FX` · `$440 × FX` |
| **Calc Runs / UTC Month**      | 10               | 100                      | 500                      |
| **Active Cases**               | 3                | 25                       | 150                      |
| **AI Memos / UTC Month**       | 0                | 25                       | 100                      |
| **PDF/MD Exports / UTC Month** | 0 (Preview only) | 30 (re-downloads free)   | 150 (re-downloads free)  |
| **Storage Cap**                | Preview only     | 100 MB                   | 500 MB                   |

## 3. Why `BASE_PLAN_CATALOG` Stays Provider-Free

[plan-catalog.ts](../../packages/payments/src/subscriptions/plan-catalog.ts) defines `free_permanent`, `creator_monthly`, `creator_annual`, `publisher_monthly`, and `publisher_annual` without Razorpay `plan_...`, Cashfree `plan_id`, or PayPal `P-...` IDs. Provider-specific IDs and multi-currency price-book mappings live in adapter configuration and `STEP-028`/`STEP-032` persistence, keeping `@nimphy/domain` and all six product pillars 100% provider-independent (`P-10`).

## 4. Open Dependencies Before Production Launch

- **`OQ-015`–`OQ-017`:** Owner sign-off on `docs/step-027-subscription-commercial-policy.md` §14 Decision Register (including FX source, freshness, rounding, outage fallback, and automatic FX-based renewal repricing).
- **`OQ-018` (`STEP-026`):** Owner KYC and written confirmation from India PSP (Razorpay/Cashfree) and International PSP (PayPal / Razorpay Intl / Cashfree Intl).
- **`OQ-009` & `OQ-011`:** Indian CA/legal review on GST/export-of-services (FIRA/Purpose Code), refund/consumer law terms, and post-deletion ledger retention.
- **`ADR-017` (`STEP-045`):** Production LLM provider selection and verified per-token pricing.
