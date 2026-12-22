# STEP-025 Conceptual Notes — Subscription-First Commercial Foundation

## 1. Subscription-First Architecture (`ADR-028`, 2026-12-21)

- **Three-Plan Model:** `Free` (`free_permanent`), `Creator` (`creator_monthly`, `creator_annual`), `Publisher` (`publisher_monthly`, `publisher_annual`).
- **Pending Policy Discipline:** Unresolved commercial parameters (`OQ-015`–`OQ-018`) are modeled explicitly as `pending_policy` rather than hard-coded numbers.
- **Period Usage vs. Lifetime Counts:**
  - `countUserCalculationsInPeriod` accepts an optional `periodStart`. When `subscription?.currentPeriodStart` is present, it returns the current-period count (`periodStatus: 'determined'`).
  - When no billing period boundary exists (such as `Free` before `STEP-027`), `calculationQuota.used` is `null` (`periodStatus: 'pending_policy'`) and lifetime runs are labelled separately as `lifetimeUsed`.
  - `NIMPHY_FREE_CALCULATION_LIMIT` alone never silently activates enforcement while policy is `pending_policy`; explicit `NIMPHY_FREE_QUOTA_POLICY_STATUS=configured` is required, and `evaluateCalculationQuotaAccess` fails closed if configured without a determinable period boundary.
- **Idempotency & Quota Ordering:**
  - In `runCalculationUseCase`, ownership (`caseRepo.getRevision`), persisted input validation, and `findRunByRequestIdentity` execute **before** `assertCalculationQuotaAllowedUseCase`. Valid idempotent retries succeed even if the user has since reached their calculation quota.
- **Separation of Concerns:**
  - `packages/payments/src/subscriptions/` holds pure domain contracts, 11-state lifecycle (`evaluateSubscriptionTransition` with safe unknown-status rejection), entitlement resolver, and `SubscriptionProviderPort` (zero I/O, zero `Date.now()`).
  - `packages/persistence/migrations/008_subscription_foundation.sql` & `PgSubscriptionRepository` hold server-authoritative persistence with least-privilege `nimphy_app` / `nimphy_purge` grants.
  - `apps/web/lib/subscriptions/` & `SubscriptionPlanStatusPanel` expose `GET /api/v1/plans`, `GET /api/v1/subscriptions/me`, and subscription-first dossier status without any one-time checkout UI.
  - `apps/web/lib/payments/handlers.ts` serves minimal `410 ERR-PAY-006` tombstones for retired `EP-015`, `EP-016`, `EP-017` without any payment-provider or order-repository dependencies.
  - `packages/persistence/src/payments/historical-case-entitlement-repository.ts` provides a narrow, read-only `PgHistoricalCaseEntitlementRepository` for `ADR-018` historical per-case entitlement checks.
- **Commands & Verification:**
  - `pnpm typecheck` — verifies strict TypeScript across all workspace projects.
  - `pnpm arch:check` — verifies 23 architecture docs, markdown links, and inward-only package dependency boundaries (`@nimphy/payments -> @nimphy/domain`, `@nimphy/persistence -> @nimphy/domain`).
  - `pnpm test` — runs Vitest unit, API, and `axe-core` component tests.
  - `pnpm test:db` — runs ephemeral PostgreSQL 18.6 migration (`001`–`008`), constraint, role-privilege, and repository integration tests.
- **Roadmap Progression:** `STEP-025` (Foundation) → `STEP-026` (Provider Onboarding & Eligibility Gate) → `STEP-027` (Policy Ratification) → `STEP-028` (Migration `009` for `recurring_payments`, `settlement_records`, generalized `webhook_events`) → `STEP-029` (Provider-Contract Hardening & Utility Extraction) → `STEP-030`–`STEP-039` (UPI AutoPay, PayPal Subscriptions, Checkout UX, Webhooks, Renewals, Shared Metering Enforcement in `STEP-035`, Cancellations, Reconciliation, Historical Order Audit in `STEP-038`, E2E).

---

## Appendix A — Retired Legacy Orders v2 Notes

> **Status:** All obsolete PayPal Orders v2 application code (`PayPalPort`, `PayPalSandboxAdapter`, `FakePayPalAdapter`, `PgOrderRepository`, `DossierCheckoutPanel`, `createOrderApi`, and one-time order/price-point use-cases) was permanently removed in `STEP-025`. Legacy one-time checkout endpoints (`EP-015`, `EP-016`, `EP-017`) remain as minimal `410 ERR-PAY-006` tombstones, while Migration `007` (`orders`, `price_points`, `entitlements`, `payment_events`) historical tables and records remain intact and read-only (`PgHistoricalCaseEntitlementRepository` for `ADR-018` compatibility).
