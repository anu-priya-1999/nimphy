# STEP-031 Implementation Record — International Subscription Provider Disposition & ADR-029 Decision

**Date:** `2026-12-29`  
**Status:** Owner Strategic Direction Accepted (`ADR-029` Accepted `2026-12-29`) — **Not Implementation-Complete; Blocked Pending Written Provider Confirmations & External Gate Closure (No Adapter Code Implemented)**

## Summary of Changes
1. **PayPal Subscriptions Eligibility Revalidation:**
   - Verified `platforms/subscriptions/integrate/` applies to multiparty/partner integrations requiring select-partner status, a Build Notation (BN) code, and `PayPal-Auth-Assertion`, whereas direct first-party merchant Subscriptions (`/v1/catalogs/products`, `/v1/billing/plans`, `/v1/billing/subscriptions`) do not require a BN code.
   - Confirmed INR is unsupported in PayPal Subscriptions, PayPal India prohibits domestic Indian payments, and sandbox access does not prove production approval for an India Individual/Sole Proprietor SaaS merchant.
2. **Replacement Candidate Evaluation (`docs/step-031-international-provider-disposition.md`):**
   - Evaluated **Cashfree International Card Subscriptions** (`CONDITIONALLY_ELIGIBLE`), **Razorpay International Card Subscriptions** (`CONDITIONALLY_ELIGIBLE`), **Paddle Billing (MoR)** (`CONDITIONALLY_ELIGIBLE`), and **Lemon Squeezy (MoR)** (`NOT_ELIGIBLE` / disqualified due to `2026-11-16` sign-up closure, `2027-03-31` shutdown, and Stripe Managed Payments excluding India).
3. **Owner Decision (`ADR-029` Accepted) & Checklists:**
   - Updated **`ADR-029`** in `docs/architecture/18-architecture-decision-records.md` to **`Accepted`** for the strategic direction (**Direct PSP first, Paddle Merchant of Record fallback**) and evaluation sequence (`1.` Cashfree International priority 1, `2.` Razorpay International in parallel, `3.` Paddle Billing MoR fallback, `4.` PayPal Subscriptions optional future only with written approval, `5.` Lemon Squeezy disqualified).
   - Recorded that **no international provider has yet received merchant-specific approval** and **no provider adapter implementation is authorized solely by `ADR-029`**.
   - Updated `docs/step-031-international-provider-disposition.md` with the 9 remaining gates and separate manual confirmation checklists for Cashfree, Razorpay, and Paddle.
   - Synchronized `docs/architecture/17-implementation-roadmap.md`, `docs/architecture/02-product-scope-and-requirements.md` (`OQ-018`), and `docs/DESIGN.md` (§1 and §42).
4. **Preservation & Verification:**
   - Preserved all uncommitted `STEP-032`/`STEP-033` files untouched.
   - Verified `pnpm docs:check` and `pnpm arch:check` pass.
