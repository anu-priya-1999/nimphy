# STEP-027 Implementation & Policy Record — Subscription Product, Pricing, Quota & Lifecycle

> **Governance Label:**
>
> - **Approved (`ADR-028`) & Confirmed (`OQ-015-03`, `OQ-015-05`):** Three-plan subscription-only model (`Free`, `Creator`, `Publisher`), monthly/annual paid intervals, prohibition of one-time/pay-per-export products, **dynamic USD-to-INR derivation (`OQ-015-03`)**, and **11-month / 8.33% ("1 month free") annual billing rule (`OQ-015-05`)**.
> - **Proposed (`STEP-027`):** All monthly base prices (`$20`/`$40`), derived annual amounts (`$220`/`$440`), quotas, trials, operational FX decisions, and lifecycle rules below are **recommendations pending explicit owner approval** (`OQ-015`–`OQ-017`, `ADR-027`).

---

## 1. Why Commercial Policy Comes Before Billing Code

Writing payment-adapter or quota-enforcement code before ratifying commercial policy creates silent bugs: hard-coded prices, mismatched currency rounding, broken idempotency on quota checks, and illegal or unfair cancellation cutoffs. `STEP-027` bridges `STEP-026` (what payment rails allow) and `STEP-028`–`STEP-037` (what Nimphy builds).

### Anchors in the Codebase (`STEP-025`)

- **Plan Catalogue:** [plan-catalog.ts](../../packages/payments/src/subscriptions/plan-catalog.ts) (`BASE_PLAN_CATALOG` with `free_permanent`, `creator_monthly`, `creator_annual`, `publisher_monthly`, `publisher_annual`; all paid prices `pending_policy`).
- **Domain Types & Metrics:** [types.ts](../../packages/payments/src/subscriptions/types.ts) (`SUBSCRIPTION_STATUSES`, `ENTITLEMENT_CAPABILITIES`, `USAGE_METRICS`).
- **Entitlement & Quota Resolver:** [entitlement-resolver.ts](../../packages/payments/src/subscriptions/entitlement-resolver.ts) (`resolveSubscriptionEntitlements`, `evaluateCalculationQuotaAccess`).
- **Lifecycle State Machine:** [subscription-state-machine.ts](../../packages/payments/src/subscriptions/subscription-state-machine.ts) (`evaluateSubscriptionTransition`, `isSubscriptionAccessEligible`).
- **Provider Boundary:** [provider-port.ts](../../packages/payments/src/subscriptions/provider-port.ts) (`SubscriptionProviderPort`).
- **Use-Cases & Persistence:** [use-cases.ts](../../apps/web/lib/subscriptions/use-cases.ts), [subscription-repository.ts](../../packages/persistence/src/payments/subscription-repository.ts), [008_subscription_foundation.sql](../../packages/persistence/migrations/008_subscription_foundation.sql).

---

## 2. Subscription Lifecycle & Failure-Recovery Architecture

```mermaid
stateDiagram-v2
  [*] --> CREATED: User initiates checkout (Tx A)
  CREATED --> AUTHORIZATION_PENDING: PSP mandate/sub session created
  AUTHORIZATION_PENDING --> ACTIVE: Verified webhook/poll (first payment/auth)
  AUTHORIZATION_PENDING --> EXPIRED: Auth TTL elapsed
  ACTIVE --> RENEWAL_DUE: Period boundary reached (UTC)
  RENEWAL_DUE --> ACTIVE: RENEWAL_SUCCEEDED
  RENEWAL_DUE --> PAST_DUE: DEBIT_FAILED (insufficient funds / AFA pending)
  PAST_DUE --> RETRY_PENDING: PSP retry scheduled (e.g., Cashfree 1+3)
  RETRY_PENDING --> ACTIVE: RENEWAL_SUCCEEDED
  RETRY_PENDING --> GRACE_PERIOD: RETRIES_EXHAUSTED (7-day grace proposed)
  GRACE_PERIOD --> ACTIVE: Late payment recovered
  GRACE_PERIOD --> EXPIRED: GRACE_EXPIRED (fallback to Free)
  ACTIVE --> CANCELLED_AT_PERIOD_END: User cancels (retains paid-through access)
  CANCELLED_AT_PERIOD_END --> EXPIRED: PERIOD_ENDED
  ACTIVE --> SUSPENDED_OR_REVOKED: Verified refund / chargeback / account deletion
```

### Key Policy-to-Code Gap Found in `STEP-027`

In [subscription-state-machine.ts](../../packages/payments/src/subscriptions/subscription-state-machine.ts), `MANDATE_REVOKED` currently transitions `ACTIVE` → `SUSPENDED_OR_REVOKED` (which immediately revokes paid access). Under `STEP-027`'s recommended policy, **customer-initiated UPI mandate revocation in an external UPI app without a refund/chargeback** should stop future renewals while **retaining paid-through access until `current_period_end`**. In `STEP-036`, this should be split into `EXTERNAL_MANDATE_REVOKED` (→ `CANCELLED_AT_PERIOD_END`) vs. `REFUND_OR_REVERSAL_REVOKED` (→ `SUSPENDED_OR_REVOKED`).

---

## 3. Worked Financial Examples (Unit Economics)

_All AI token costs below are illustrative placeholders because `ADR-017` (production AI provider) is `OPEN`._

### Example A — Creator India Monthly (`$20 × current USD/INR rate` Proposed) at Heavy AI Cap (`25` memos)

1. **Gross Revenue:** `INR_base = $20 × current USD/INR rate` (rounded per approved rounding policy; e.g., expressed in USD-equivalent `$20.00` before FX conversion)
2. **Razorpay Domestic UPI Fee (`2.0% + 18% GST`):** `2.36% × INR_base`
3. **AI Cost (Placeholder at `$0.05/memo` × 25):** `$1.25` (in INR equivalent)
4. **Refund Reserve (`2%`):** `2% × INR_base` (`$0.40` equivalent)
5. **Estimated Contribution:** `~$20.00 - $0.47 - $1.25 - $0.40 = ~$17.88` equivalent (**~89.4%**) _(or **82.9%–92.9%** across the `$0.02–$0.10/memo` + `$0.05` infra placeholder band)_

- _What if AI were unlimited and a user ran 400 memos?_ `400 × $0.05 = $20.00` → **negative contribution after PSP & refund reserves**. This proves why task-based monthly AI caps (`25` Creator / `100` Publisher) are mandatory.

### Example B — Creator International Monthly (`$20.00` Proposed) via PayPal India

1. **Gross Revenue:** `$20.00`
2. **PayPal Fee (Historical `4.40% + $0.30` + `18% GST on fee`):** `(0.88 + 0.30) × 1.18 = $1.39` _(excludes FX spread)_
3. **AI Cost (Typical 8 memos × `$0.05` placeholder):** `$0.40`
4. **Infra/Storage + 2% Refund Reserve:** `$0.10 + $0.40 = $0.50`
5. **Estimated Contribution:** `$20.00 - $1.39 - $0.40 - $0.50 = $17.71` (**~88.6%**)

---

## 4. Failure Scenarios & Deterministic Handling

| Scenario                                                                  | Recommended Policy                                                 | Technical Enforcement                                                                                                                         |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Idempotent retry on `calculate.run` after Free quota (10/10) is hit**   | Replay must succeed without consuming an 11th unit                 | `runCalculationUseCase` checks `findRunByRequestIdentity` **before** `assertCalculationQuotaAllowedUseCase` (`STEP-025`)                      |
| **User deletes a case after running 10 calculations on Free**             | Quota is **not** refunded (prevents delete-and-recalculate bypass) | `STEP-035` must track monthly usage via an append-only/monotonic counter or non-deleted+deleted run count, not only active cases              |
| **Browser redirects to `/checkout/return?status=success` before webhook** | No paid access granted on redirect alone (`INV-13`)                | UI polls `GET /api/v1/subscriptions/me`; access activates only after verified webhook or `getSubscriptionStatus()`                            |
| **Annual INR (`$220 × FX` or `$440 × FX` + tax) > ₹15,000 UPI AutoPay**   | Requires customer AFA after ≥24h PDN (and provider confirmation)   | Subscription enters `RENEWAL_DUE` / `PAST_DUE` while awaiting AFA; succeeds to `ACTIVE` or enters `GRACE_PERIOD` on timeout                   |
| **FX service unavailable when customer requests INR checkout**            | Fail closed; never silently substitute a stale FX rate             | Show clear unavailability notice (or USD option if eligible); never label stale/unavailable rate as real-time                                 |
| **USD/INR rate moves after INR subscription is active**                   | Do not silently change active recurring INR debit                  | Persist confirmed INR amount + FX snapshot at creation; any change requires compliant notice/consent/mandate process (`OQ-016-08` unresolved) |

---

## 5. Design Alternatives & Trade-Offs

- **Calendar-Month UTC vs. Rolling 30-Day Quota:** Calendar-month UTC is deterministic and easy to explain ("resets 1st of month UTC"); rolling 30-day is slightly smoother for mid-month signups but harder to reason about and query.
- **No Card-Upfront Trial vs. 14-Day Trial:** Permanent `Free` (`CALCULATE` + `EP-013`) eliminates UPI AutoPay ₹1 mandate setup + cancellation friction at launch.
- **Defer Mid-Cycle Proration vs. Instant Proration:** Deferring mid-cycle upgrades/downgrades to next cycle (or cancel+resubscribe) avoids incompatible mid-cycle edits on Razorpay UPI AutoPay and complex partial-refund ledger math at MVP.
