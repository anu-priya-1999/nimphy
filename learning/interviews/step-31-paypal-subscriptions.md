# STEP-031 Technical Interview Prep — International Recurring Payments & MoR vs. Direct PSP

1. **Why must we separate PayPal's `platforms/subscriptions/integrate/` documentation from `docs/subscriptions/integrate/`?**
   - `platforms/subscriptions/integrate/` governs multiparty/marketplace integrations (requiring select-partner status, BN code, and `PayPal-Auth-Assertion`). Direct merchant Subscriptions (`/v1/billing/subscriptions`) do not require a BN code, yet an India Individual/Sole Proprietor still faces strict production underwriting and INR non-support.
2. **Why does Sandbox access not prove Production eligibility for international recurring billing?**
   - Developer portals issue sandbox credentials to test API payloads without performing merchant KYC, FEMA/RBI Purpose Code checks, or recurring-card/Reference Transaction underwriting.
3. **What is the architectural difference between a Direct PSP (Cashfree/Razorpay) and a Merchant of Record (Paddle) behind `SubscriptionProviderPort`?**
   - With a Direct PSP, Nimphy is the Seller of Record: `PlanCatalog` prices map directly to INR-settled transactions with per-transaction fees (~3% + GST + FX), and Nimphy owns foreign VAT/GST/sales-tax compliance. With an MoR like Paddle, Paddle is the Seller of Record, calculates and remits global VAT/GST on top of or inclusive of plan prices, handles chargebacks directly, and disburses monthly net payouts in USD/EUR/GBP (`5% + $0.50`), requiring `settlement_records` and tax-inclusive reporting alignment.
4. **Why was Lemon Squeezy disqualified during this evaluation?**
   - Lemon Squeezy closed new merchant sign-ups on `2026-11-16` and is shutting down on `2027-03-31`, migrating to Stripe Managed Payments, which excludes India-based businesses.
5. **Why is `ADR-029` marked `Accepted` while `STEP-031` remains not implementation-complete?**
   - `ADR-029` (`Accepted` `2026-12-29`) ratifies the **strategic direction and evaluation sequence** ("Direct PSP first, Paddle Merchant of Record fallback": Cashfree International #1, Razorpay International in parallel, Paddle MoR fallback, PayPal optional future only with written approval). It does **not** grant merchant-specific production approval or authorize adapter code; `STEP-031` remains gated on the 9 written commercial, underwriting, and tax confirmations under `OQ-018` and `OQ-009`.
