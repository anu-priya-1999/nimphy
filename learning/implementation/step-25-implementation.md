# STEP-025 Implementation — Subscription-First Commercial Foundation (`ADR-028`)

## 1. Beginner-to-Advanced Architecture Overview

### 1.1 Core Concepts (Beginner-Friendly)

- **What is a Plan?** A commercial tier definition (`Free`, `Creator`, `Publisher`) describing what capabilities a customer gets. Plans do not belong to a specific user.
- **How do Plans and Billing Periods differ?** A _plan tier_ (`Creator`) is independent of _billing interval_ (`monthly` vs `annual`). `Free` is `permanent` (no recurring billing interval).
- **What is a Subscription?** A user's ongoing, time-bounded commercial relationship with a paid plan (`Creator` or `Publisher`), tracked through 11 lifecycle states (`CREATED` → `AUTHORIZATION_PENDING` → `ACTIVE` → `RENEWAL_DUE` → `PAST_DUE` / `RETRY_PENDING` / `GRACE_PERIOD` → `CANCELLED_AT_PERIOD_END` / `EXPIRED` / `SUSPENDED_OR_REVOKED`).
- **What is an Entitlement?** The server-side answer to _"Can this user perform capability X right now?"_ (e.g., `calculate.run`, `calculate.export_dossier`, `ai.memo_draft`). Product pillars query entitlements, never raw payment-provider tables.
- **Why are Payment and Subscription different?** A subscription is the ongoing agreement; a payment is a single billing-cycle charge attempt; a settlement is the bank payout from the PSP to Nimphy's bank account (`STEP-028`). Separating them prevents a temporary retry or bank payout delay from corrupting subscription identity.
- **Why do Provider-Independent Abstractions matter?** Nimphy must support India UPI AutoPay (`STEP-030`) and International PayPal Subscriptions (`STEP-031`) without leaking Cashfree, Razorpay, or PayPal SDKs into `CALCULATE`, `DISCOVER`, `VALIDATE`, `CREATE`, `PRODUCE`, or `OPTIMISE`.

### 1.2 Implemented Components & Data Flow

```mermaid
flowchart LR
  UI["DossierPreviewView / SubscriptionPlanStatusPanel"] -->|"SSR / GET /api/v1/subscriptions/me"| UC["getUserEntitlementSummaryUseCase"]
  API_PLANS["GET /api/v1/plans"] --> UC_PLANS["listSubscriptionPlansUseCase"]
  CALC["runCalculationUseCase"] -->|"1. Auth & Ownership -> 2. Validate -> 3. Idempotent Replay"| IDEM["findRunByRequestIdentity"]
  CALC -->|"4. New Calculation Only"| QUOTA["assertCalculationQuotaAllowedUseCase"]
  UC --> REPO["PgSubscriptionRepository (008_subscription_foundation.sql)"]
  UC_PLANS --> REPO
  QUOTA --> REPO
  UC --> RESOLVER["resolveSubscriptionEntitlements (@nimphy/payments)"]
  QUOTA --> RESOLVER
  PORT["SubscriptionProviderPort"] --> FAKE["FakeSubscriptionProviderAdapter (tests)"]
  LEGACY["EP-015 / EP-016 / EP-017"] -->|"410 ERR-PAY-006"| DISABLED["Retired Tombstones (Decoupled)"]
```

- **`@nimphy/domain` (`packages/domain/src/identifiers/branded-ids.ts`):** Added `PlanId`, `SubscriptionId`, and `SubscriptionEntitlementId` branded types and parsers.
- **`@nimphy/payments` (`packages/payments/src/subscriptions/`):**
  - `types.ts`: Distinct types for `PlanCatalogEntry`, `BillingPeriodWindow`, `SubscriptionSnapshot`, `ProviderTransactionRef`, `EntitlementGrant`, `EntitlementSummary`, and `UsageCounterSnapshot` / `QuotaCheckResult` (with `periodStatus: 'determined' | 'pending_policy'` and `lifetimeUsed` separated from period-scoped `used`).
  - `plan-catalog.ts`: `listCanonicalPlanCatalog`, `getCanonicalPlan`, `resolvePlanKey`, `isValidPlanIntervalCombination` (`Free` permanent; `Creator`/`Publisher` monthly or annual; paid prices default to `pending_policy`).
  - `subscription-state-machine.ts`: Pure `evaluateSubscriptionTransition` (11 states from `doc 08 §15.2`, safely rejecting unknown runtime `currentStatus` values without throwing) and `isSubscriptionAccessEligible(subscription, nowIso)` (no `Date.now()`).
  - `entitlement-resolver.ts`: Pure `resolveSubscriptionEntitlements`, `evaluateCapabilityAccess`, `evaluateCalculationQuotaAccess` (never substitutes lifetime count for period usage; fails closed if a quota limit is explicitly configured without a determinable period boundary).
  - `provider-port.ts` & `fake-provider-adapter.ts`: Initial `SubscriptionProviderPort` and deterministic `FakeSubscriptionProviderAdapter`.
- **`@nimphy/persistence` (`packages/persistence/`):**
  - `migrations/008_subscription_foundation.sql`: Forward-only migration creating `subscription_plans` (seeded with 5 canonical entries in `pending_policy` state), `subscriptions` (partial unique index `subscriptions_one_non_terminal_per_user`), and `subscription_entitlements` with least-privilege `nimphy_app` / `nimphy_purge` grants.
  - `src/payments/subscription-repository.ts`: `PgSubscriptionRepository` (`listActivePlans`, `getPlanByTierAndInterval`, `getCurrentSubscriptionForUser`, `getActiveEntitlementForUser`, `countUserCalculationsInPeriod`, `createPendingSubscription` with `pg_advisory_xact_lock`).
  - `src/payments/historical-case-entitlement-repository.ts`: `PgHistoricalCaseEntitlementRepository` (narrow, read-only `ADR-018` reader over `entitlements` with user and case ownership checks, independent of `OrderRepository` or PayPal).
- **`@nimphy/web` (`apps/web/`):**
  - `lib/subscriptions/use-cases.ts` & `handlers.ts`: `GET /api/v1/plans`, `GET /api/v1/subscriptions/me`, `resolveFreeCalculationLimitFromEnv` (requires explicit `NIMPHY_FREE_QUOTA_POLICY_STATUS=configured` alongside `NIMPHY_FREE_CALCULATION_LIMIT`), and `assertCalculationQuotaAllowedUseCase`.
  - `lib/calculations/use-cases.ts`: `runCalculationUseCase` enforces ownership and revision validation, resolves `findRunByRequestIdentity` **before** calling `assertCalculationQuotaAllowedUseCase` so valid idempotent replays never fail on quota exhaustion.
  - `lib/payments/handlers.ts` & `lib/api/errors.ts`: `EP-015` (`GET /api/v1/price-points/active`), `EP-016` (`POST /api/v1/cases/[caseId]/orders`), and `EP-017` (`GET /api/v1/orders/[orderId]`) are decoupled from legacy payment dependencies and return `410 ERR-PAY-006` (`401 ERR-AUTH-001` when unauthenticated).
  - `components/domain/subscription-plan-status-panel.tsx`: Renders subscription-first status in `DossierPreviewView` and `/cases/[id]/runs/[runId]/dossier` with zero one-time checkout UI.

### 1.3 Security Boundaries, Failure Cases & Roadmap Scope

- **Trusted State (`INV-13`, `P-05`):** Browser query parameters (`?plan=publisher`), redirects, and client payloads are never trusted. `getUserEntitlementSummaryUseCase` derives `effectivePlanTier` strictly from PostgreSQL `subscriptions` + `isSubscriptionAccessEligible` + `countUserCalculationsInPeriod` (excluding `pending_deletion` cases).
- **Period vs. Lifetime Separation:** When no billing period boundary exists (`subscription?.currentPeriodStart ?? null` is `null`), `calculationQuota.used` is `null` (`periodStatus: 'pending_policy'`) and lifetime runs are reported separately as `lifetimeUsed`.
- **Scope Boundary:** Unresolved commercial policies (`OQ-015`–`OQ-018`) remain `pending_policy` until `STEP-026`/`STEP-027`. Remaining schema expansion (`recurring_payments`, `settlement_records`, generalized `webhook_events`) belongs to `STEP-028` (Migration `009`), provider-contract hardening and utility extraction belong to `STEP-029`, live PSP adapters belong to `STEP-030`/`STEP-031`, and concurrency-safe quota enforcement belongs to `STEP-035`.

---

## Appendix A — Retired Historical Work (PayPal Orders v2)

> **Status:** Under `ADR-028` (Accepted 2026-12-21), one-time dossier purchasing is permanently retired. All obsolete PayPal Orders v2 application code (`PayPalPort`, `PaymentError` hierarchy, `FakePayPalAdapter`, `PayPalSandboxAdapter`, `paypal-config.ts`, `PgOrderRepository`, `createOrderApi`, `DossierCheckoutPanel`, and one-time order/price-point use-cases) was permanently removed in `STEP-025`. Only the three minimal `410 ERR-PAY-006` API tombstones (`EP-015`, `EP-016`, `EP-017`), Migration `007` (`orders`, `price_points`, `entitlements`, `payment_events`) historical tables/records, `STEP-024` pure state machines, and the narrow read-only `PgHistoricalCaseEntitlementRepository` (`ADR-018` compatibility) remain.
