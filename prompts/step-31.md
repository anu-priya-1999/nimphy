# STEP-031 Prompt — International Subscription Provider Disposition & ADR-029 Owner Decision

## Objective

Resolve the `STEP-031` PayPal Subscriptions eligibility gate (`STEP-026` / `OQ-018`) and apply the owner's `2026-12-29` strategic decision (**Direct PSP first, Paddle Merchant of Record fallback**) to `ADR-029` (`Accepted` for strategic direction & evaluation sequence only) and `STEP-031` documentation without implementing any adapter code or disturbing uncommitted `STEP-032`/`STEP-033` work.

## Key Requirements

1. **Revalidate PayPal Subscriptions Eligibility:**
   - Check `https://developer.paypal.com/platforms/subscriptions/integrate/` (select partners only, BN code, INR unsupported) vs. direct first-party merchant Subscriptions (`https://developer.paypal.com/docs/subscriptions/integrate/`).
   - Assess India Individual/Sole Proprietor production access, BN code issuance, sandbox vs. production separation, required permissions, and commercial restrictions without confusing Orders v2 with Subscriptions.
2. **Evaluate Replacement Candidates:**
   - Cashfree International Card Subscriptions.
   - Razorpay International Card Subscriptions.
   - Merchant of Record (MoR) providers: Paddle Billing and Lemon Squeezy.
   - Distinguish published API capability from merchant-specific approval across all evaluation dimensions including `SubscriptionProviderPort` compatibility.
3. **Apply Owner Decision to `ADR-029` (`Accepted`):**
   - Set `ADR-029` status to `Accepted` for the strategic direction (**Direct PSP first, Paddle Merchant of Record fallback**) and evaluation sequence (`1.` Cashfree International #1, `2.` Razorpay International parallel, `3.` Paddle Billing MoR fallback, `4.` PayPal Subscriptions optional future only with written approval, `5.` Lemon Squeezy disqualified).
   - Explicitly record that no provider has merchant-specific production approval yet and no provider adapter implementation is authorized solely by this decision.
4. **Update STEP-031 Disposition, Checklists & Preserve Local Work:**
   - Record all 9 remaining external/tax gates and separate manual confirmation checklists for Cashfree, Razorpay, and Paddle in `docs/step-031-international-provider-disposition.md`.
   - Do not mark `STEP-031` implementation-complete; preserve all uncommitted `STEP-032`/`STEP-033` files; do not send outreach or stage/commit.
