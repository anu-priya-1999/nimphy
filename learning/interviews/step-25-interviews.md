# STEP-025 Technical Interview Preparation — Subscription-First Commercial Foundation

## Beginner / SDE1–SDE2 Questions

1. **What is the difference between a Plan, a Billing Period, a Subscription, a Payment, and an Entitlement in Nimphy?**

   - **Plan:** The product tier (`Free`, `Creator`, `Publisher`) describing what capabilities exist (`packages/payments/src/subscriptions/plan-catalog.ts`).
   - **Billing Period:** The cadence (`permanent` for Free; `monthly` or `annual` for paid plans) and the UTC `[periodStart, periodEnd)` window.
   - **Subscription:** A specific user's ongoing commercial state (`ACTIVE`, `GRACE_PERIOD`, `CANCELLED_AT_PERIOD_END`, `EXPIRED`, etc.).
   - **Payment:** A single charge attempt for a billing cycle (`INITIATED`, `SUCCESSFUL`, `FAILED`, `REFUNDED`, deferred to `STEP-028`).
   - **Entitlement:** The server-derived permission check (`calculate.run`, `calculate.export_dossier`, `ai.memo_draft`) that product pillars actually query (`resolveSubscriptionEntitlements`).

2. **Why does `Free` plan quota enforcement never alter calculation math?**

   - Per `P-01` and `ADR-028`, `Free` limits govern _whether_ a user can start another calculation run (`assertCalculationQuotaAllowedUseCase` -> `402 ERR-PAY-001` when `used >= limit`), never the financial formulas or rounding inside `@nimphy/calc-engine`.

3. **Why did we retire `EP-015`, `EP-016`, and `EP-017` server-side with `410 ERR-PAY-006` instead of only removing the checkout UI?**
   - Removing a button in React does not stop an authenticated user from calling `POST /api/v1/cases/{caseId}/orders` directly with `curl` or `fetch`. Decoupled `410 ERR-PAY-006` tombstones in `apps/web/lib/payments/handlers.ts` guarantee zero PayPal calls, zero order writes, and zero entitlement grants even if a client replays legacy endpoints, while removing all obsolete Orders v2 application code from the codebase.

## Senior-Level Questions

4. **How does `resolveSubscriptionEntitlements` handle `CANCELLED_AT_PERIOD_END` and `GRACE_PERIOD` deterministically?**

   - `isSubscriptionAccessEligible(subscription, nowIso)` in `packages/payments/src/subscriptions/subscription-state-machine.ts` accepts an explicit `nowIso` timestamp (zero `Date.now()` calls in `@nimphy/payments`). For `CANCELLED_AT_PERIOD_END`, access is granted only when `nowMs < Date.parse(periodEndIso)`. For `GRACE_PERIOD`, access is granted only when `nowMs < Date.parse(gracePeriodEndsAtIso)`.
   - _Follow-up:_ What happens if an unknown runtime `currentStatus` is passed to `evaluateSubscriptionTransition`? It checks `Object.prototype.hasOwnProperty.call(TRANSITION_TABLE, currentStatus)` and returns `{ allowed: false, reason: ... }` deterministically instead of throwing a `TypeError`.

5. **Why must `runCalculationUseCase` resolve `findRunByRequestIdentity` _before_ calling `assertCalculationQuotaAllowedUseCase`?**

   - A retry of an already-persisted, valid calculation (`revisionId`, `engineVersion`, `requestParamsHash`) is idempotent and must not consume another quota unit or fail with `402 ERR-PAY-001` simply because the user subsequently reached their quota. Ownership (`caseRepo.getRevision`) and payload/revision validation still run first so unauthorized or malformed requests cannot bypass checks.

6. **Why must `getUserEntitlementSummaryUseCase` separate `lifetimeUsed` from period-scoped `used` (`periodStatus`)?**

   - Until `STEP-027` ratifies whether Free calculation limits are calendar-month, rolling-30-day, or lifetime, fabricating a boundary or presenting a lifetime count as "current period usage" is misleading. When `currentPeriodStart` is unavailable, `calculationQuota.used` is `null` (`periodStatus: 'pending_policy'`) and `lifetimeUsed` is labelled separately. Furthermore, `NIMPHY_FREE_CALCULATION_LIMIT` alone cannot activate quota enforcement without explicit `NIMPHY_FREE_QUOTA_POLICY_STATUS=configured` (and if configured without a determinable period boundary, `evaluateCalculationQuotaAccess` fails closed).

7. **How did you remove one-time purchasing without breaking historical `ADR-018` auditability?**
   - We permanently removed all obsolete Orders v2 application code (`PayPalPort`, `PayPalSandboxAdapter`, `FakePayPalAdapter`, `PgOrderRepository`, `DossierCheckoutPanel`, `createOrderApi`), left `EP-015`, `EP-016`, `EP-017` as minimal `410 ERR-PAY-006` tombstones, and extracted a narrow, read-only `PgHistoricalCaseEntitlementRepository` over Migration `007` `entitlements`. `resolveSubscriptionEntitlements` honors an active historical `ADR-018` `dossier_export` entitlement via `source: 'historical_case_entitlement'` without converting it into a subscription or depending on `OrderRepository`.

## Staff-Level Questions

8. **Why does Migration `008_subscription_foundation.sql` seed paid plans with `pricing_status = 'pending_policy'` and `amount_minor = NULL`?**

   - Because `OQ-015` (exact prices, currencies, and quotas) is an unresolved owner decision (`STEP-027`). Hard-coding placeholder prices in migrations or UI would violate `ADR-028` and risk shipping unapproved pricing. The `CHECK` constraints enforce `(amount_minor IS NULL) = (currency IS NULL)` and allow `pricing_status = 'configured'` only when both `amount_minor > 0` and `currency` are explicitly set.

9. **How does `subscriptions_one_non_terminal_per_user` plus `pg_advisory_xact_lock` prevent duplicate active subscriptions?**
   - `PgSubscriptionRepository.createPendingSubscription` acquires `pg_advisory_xact_lock(hashtextextended('subscription_create:' || userId, 0))` before checking for an existing non-terminal subscription and inserting `CREATED`. Even under concurrent requests, PostgreSQL serializes per-user creation and enforces the partial unique index `subscriptions_one_non_terminal_per_user` as a database-level invariant.

---

## Appendix A — Retired Historical Context (PayPal Orders v2)

> **Context:** All obsolete PayPal Orders v2 application code (`PayPalSandboxAdapter`, `PgOrderRepository`, `createOrderUseCase`, `DossierCheckoutPanel`) was permanently removed in `STEP-025`. Historical `007_payments_schema.sql` tables (`price_points`, `orders`, `entitlements`, `payment_events`) remain intact and read-only for `ADR-018` compatibility (`PgHistoricalCaseEntitlementRepository`) and `STEP-038` historical ledger reconciliation.
