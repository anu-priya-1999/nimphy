# 05 — Component Responsibilities

Related: [03](03-architecture-principles.md) (dependency rule), [06](06-database-architecture-and-schema.md), [07](07-api-architecture.md). Layer tag: **D** = domain logic (pure), **A** = application/use-case, **I** = infrastructure integration.

## M-01 `domain` (D)

- **Responsibility:** shared types and invariants: `Money`, `CurrencyCode`, `Provenance`, `Scenario`, `Marketplace`, `Format`, branded IDs, result/error types.
- **Inputs/Outputs:** none (library).
- **Owned data:** none.
- **Dependencies:** none (not even a framework).
- **Public interface:** value-object constructors (`Money.of(minor, currency)`), arithmetic that rejects mixed currency.
- **Errors:** throws `DomainError` subclasses; no I/O errors.
- **Security:** no secrets, no logging.
- **Tests:** unit + property tests (currency mismatch, overflow guard).

## M-02 `calc-engine` (D) — financial calculation engine

- **Responsibility:** compute unit economics, scenario totals, break-even, sensitivity; emit a comprehensive deterministic **trace**.
- **Inputs:** `PerUnitCalcInput` (list price minor, currency, format, pages for physical books, exact decimal string `fileSizeMb` for ebooks), `CalcRulePack` (structural interface containing royalty tiers, print/delivery policies, limits, and declared rounding policy), `engineVersion`.
- **Outputs:** `PerUnitEconomics` containing exact `Rational` intermediate amounts (`exactGrossRoyalty`, `exactApplicableCost`, `exactNetContribution`), `costBreakdown`, rounded `Money` components according to the Rule Pack's declared rounding point (`per_unit` rounds gross royalty and fractional cost once and returns integer Money; `per_total` preserves exact values and defers rounding to STEP-006 quantity aggregation), and `trace` (`CalculationTrace` with ordered steps and exact rational serializations).
- **Owned data:** none. **Dependencies:** `domain` only (`@nimphy/domain`).
- **Public interface:** `calculatePerUnitEconomics(input, rulePack): PerUnitEconomics` — pure, total, deterministic; no I/O, no network, no clock, no randomness, zero floating-point arithmetic for money.
- **Errors:** throws typed `CalcEngineError` subclasses (`CalcInputValidationError`, `CalcCurrencyMismatchError`, `CalcFormatMismatchError`, `NoMatchingRoyaltyTierError`, `RulePackIncompatibleError`, `CalcOverflowError`).
- **Security:** strict boundary validation; rejects non-string/malformed/zero/negative/excessive file sizes and out-of-bounds list prices or page counts.
- **Tests:** hand-derived golden fixtures (`fixtures/calc-engine/golden-per-unit-cases.json`), 100% branch coverage, boundary and rounding tests, property tests, byte-for-byte canonical JSON trace determinism (doc 12).

## M-03 `rules` (D + loader)

- **Responsibility:** Rule Pack schema, validation, semantic versioning, selection of the applicable pack for (marketplace, format, effective date).
- **Inputs:** Rule Pack documents (JSON) with `source`, `retrievedAt`, `effectiveFrom`, parameters, rounding policy.
- **Outputs:** validated immutable `RulePack`; `selectRulePack(marketplace, format, asOf)`.
- **Owned data:** `rule_packs` (via persistence port).
- **Dependencies:** `domain`.
- **Errors:** `RULE_PACK_NOT_FOUND`, `RULE_PACK_INVALID`.
- **Security:** only operators publish; published packs are immutable (content hash).
- **Tests:** schema validation, selection by date edge cases, hash stability.
- **Note:** Rule values must be sourced from official documents; none are asserted in this package (OQ-006).

## M-04 `cases` (A)

- **Responsibility:** use-cases for Business Case, Case Revision, Evidence, Calculation Run, Memo orchestration.
- **Inputs:** authenticated `userId`, DTOs. **Outputs:** DTOs/ids.
- **Owned data:** `business_cases`, `case_revisions`, `evidence_items`, `calculation_runs`, `memos`.
- **Dependencies:** `domain`, `rules`, `calc-engine`, `ai` (port), persistence port.
- **Public interface:** `createCase`, `saveRevision`, `attachEvidence`, `runCalculation`, `generateMemo`, `getRunTrace`. Case and account **deletion are not here**: they belong to `lifecycle` (M-12).
- **Errors:** maps to ERR codes (doc 07).
- **Security:** every function takes `userId` and enforces ownership; no cross-user reads; cases with status `pending_deletion` are invisible (404).
- **Tests:** integration with real Postgres; authorization matrix.

## M-05 `ai` (A + I)

- **Responsibility:** build grounded context, call provider via port, validate structured output, enforce budgets. Rules in doc 09.
- **Inputs:** `CalcResult`, Evidence Items (text), prompt version. **Outputs:** validated `MemoDraft` or typed failure.
- **Owned data:** `ai_invocations` (telemetry/cost, no raw prompts by default).
- **Dependencies:** `domain`; provider SDK behind `LlmPort`.
- **Errors:** `AI_UNAVAILABLE`, `AI_OUTPUT_REJECTED`, `AI_BUDGET_EXCEEDED`.
- **Security:** treats user text as untrusted (prompt injection); never sends secrets; sends minimum data.
- **Tests:** fake provider; evaluation datasets; number-grounding validator tests.

## M-06 `documents` (D + I)

- **Responsibility:** assemble Dossier structure (D, pure), render Markdown (D, pure, STEP-022A), serialize canonical `DossierDocument` (D, pure), and define `PdfPort` / `DossierStoragePort` contracts; server-side infrastructure adapters implement PDFKit rendering (`PdfPort`, ADR-012 Accepted) and S3-compatible object storage (`DossierStoragePort`, ADR-013 Accepted) in STEP-023 (full paid PDF downloads and `EP-019` remain STEP-028).
- **Inputs:** `DossierAssemblyInput` (business case metadata, calculation run snapshot, rule ref, validated `memo_draft@1.0.0` snapshot, provenance, missing evidence, disclaimers, optional evidence items and trace). **Outputs:** deeply frozen `DossierDocument` (`schemaVersion: '1.0.0'`), deterministic Markdown string (`MARKDOWN_RENDERER_VERSION: '1.0.0'`), canonical `contentHash` (`sha256:...`), canonical `DossierDocument` serialization, and (via server-side `PdfPort` adapter in STEP-023) PDF bytes with renderer and font bundle version metadata.
- **Owned data:** `dossiers`, `dossier_artifacts` (PostgreSQL authoritative for versioning, ownership, hashes, artifact references, and lifecycle state; object storage holds binary artifacts).
- **Dependencies:** `@nimphy/documents` depends **only** on `@nimphy/domain` (`@nimphy/domain`) for pure assembly, Markdown rendering, canonical `DossierDocument` serialization, canonical hashing, and port definitions (`PdfPort`, `DossierStoragePort`). PDFKit (with locally bundled licensed fonts) and the official AWS SDK for JavaScript v3 (configurable endpoints for RustFS local dev / future AWS S3) remain strictly in server-side adapters.
- **Errors:** `ASSEMBLY_INCOMPLETE`, `ASSEMBLY_INCONSISTENT`, `DOSSIER_SCHEMA_UNSUPPORTED`, `RENDER_FAILED`, `DOSSIER_HASH_ERROR`.
- **Security:** escape all untrusted user text, memo prose, evidence summaries, and `sourceRef` values in Markdown before rendering; render `sourceRef` as escaped plain text (never clickable links); PDFKit adapter enforces zero HTML interpretation, no remote resources, no browser rendering, no outbound network access, locally bundled licensed fonts, Unicode support, deterministic metadata, and controlled timestamps.
- **Tests:** assembly invariant tests (run/memo/revision consistency, immutability, unreachable break-even, sensitivity order preservation), adversarial Markdown XSS/link/fence/heading injection tests, and byte-identical determinism + canonical hash tests.

## M-07 `payments` (A + I) — Shared Commercial & Monetisation Layer

- **Responsibility:** cross-cutting Commercial & Monetisation Layer operating on a **subscription-only** model (`Free`, `Creator`, `Publisher`; monthly/annual billing; one-time purchases prohibited per `ADR-028`).
  - **Implemented (`STEP-025` Subscription-First Commercial Foundation):** three-plan catalogue (`listCanonicalPlanCatalog`, `getCanonicalPlan`), 11-state subscription lifecycle (`evaluateSubscriptionTransition`, `isSubscriptionAccessEligible`), shared provider-independent entitlement & quota resolver (`resolveSubscriptionEntitlements`, `evaluateCalculationQuotaAccess`) with read-only historical `ADR-018` per-case entitlement compatibility, initial `SubscriptionProviderPort` + `FakeSubscriptionProviderAdapter`, `PgSubscriptionRepository` over forward-only `008_subscription_foundation.sql` (`subscription_plans`, `subscriptions`, `subscription_entitlements`), server-authoritative `GET /api/v1/plans` & `GET /api/v1/subscriptions/me`, and server-side disabling (`410 ERR-PAY-006`) of legacy one-time purchase endpoints (`EP-015`, `EP-016`, `EP-017`).
  - **Historical / Retired Legacy (`STEP-024` & `ADR-018` Compatibility):** `007_payments_schema.sql` tables (`orders`, `price_points`, `payment_events`, `entitlements`) and `STEP-024` pure state machines (`order-state-machine.ts`, `settle-capture.ts`, `webhook-backoff.ts`) remain intact. Obsolete Orders v2 application code (`PayPalPort`, `PayPalSandboxAdapter`, `FakePayPalAdapter`, `PgOrderRepository`, `DossierCheckoutPanel`) was permanently removed in `STEP-025`, and read-only `ADR-018` historical entitlement checks are served by `PgHistoricalCaseEntitlementRepository`.
  - **Implemented (`STEP-029` Provider-Neutral Contracts & Utilities):** hardened `SubscriptionProviderPort` (`PaymentCurrencyCode` including `INR`, `ProviderCapabilities`, `NormalizedSubscriptionWebhookEvent`, request/capability validators), expanded `PaymentError` hierarchy with retryable classification and `redactString`/`redactValue` scrubbing, pure `computeUuidV5` & `deriveProviderIdempotencyKey` (with PayPal `PayPal-Request-Id` derivation isolated in `packages/payments/src/paypal/`), deterministic regional fake adapters (`FakeUpiAutoPayAdapter`, `FakePayPalSubscriptionsAdapter`), and server-side `fetchWithTimeout` helper in `apps/web/lib/payments/fetch-with-timeout.ts`.
  - **Implemented (`STEP-030` India UPI AutoPay Sandbox Integration):** `CashfreeUpiAutoPaySandboxAdapter` (`apps/web/lib/payments/cashfree/`) implementing `SubscriptionProviderPort` strictly against `https://sandbox.cashfree.com/pg` (`2025-01-01`/`2026-01-01`), Cashfree webhook signature verification (`verifyCashfreeWebhookSignature` over `x-webhook-timestamp` + raw body) and event normalization, RBI ₹15,000 AFA & dynamic INR quote helpers (`packages/payments/src/upi-autopay/rbi-rules.ts`), and `verifyHmacSha256WebhookSignature` (`apps/web/lib/payments/upi-webhook-signature.ts`). Production activation remains gated on `OQ-018`/`STEP-026`.
  - **Deferred / Proposed (`STEP-026`–`STEP-039`, `ADR-027` `Proposed`):** policy ratification (`STEP-027`), International PayPal Subscriptions (`STEP-031`), checkout UX (`STEP-032`), webhook intake (`STEP-033`), and concurrency-safe quota enforcement (`STEP-035`). Product pillars must not implement independent payment systems or couple directly to provider-specific behaviour.
- **Inputs:** `userId`, `caseId` (for historical `ADR-018` read-only check), subscription plan/interval, server-side usage counters.
- **Outputs:** server-authoritative plan catalogue, `EntitlementSummary` capability grants, `QuotaCheckResult` (with explicit `periodStatus` and `lifetimeUsed` separation), subscription records.
- **Owned data:** `subscription_plans`, `subscriptions`, `subscription_entitlements` (STEP-025); legacy `orders`, `payment_events`, `entitlements`, `price_points` (preserved read-only until STEP-038).
- **Dependencies:** `@nimphy/domain` only for `@nimphy/payments`; `SubscriptionProviderPort` (fake adapter in STEP-025; live PSPs in STEP-030/031); `@nimphy/persistence`.
- **Errors:** `ERR-PAY-001` (402 entitlement/quota required), `ERR-PAY-006` (410 legacy one-time purchase model retired), plus legacy `ERR-PAY-002…005` and `ERR-HOOK-001/002` (doc 07).
- **Security:** see doc 08 and doc 11; secrets server-only; zero client-trusted plan/quota flags; `NIMPHY_FREE_CALCULATION_LIMIT` cannot activate quota enforcement while `NIMPHY_FREE_QUOTA_POLICY_STATUS` is `pending_policy`.
- **Tests:** plan catalogue, 11-state transition table (including unknown runtime status), entitlement & quota resolution, idempotency-before-quota ordering, `410 ERR-PAY-006` route rejection, and `008_subscription_foundation.sql` DB constraint/advisory-lock tests.

## M-08 `auth` (I)

- **Responsibility:** session establishment and `currentUser()`; provider integration (ADR-011 **OPEN**).
- **Owned data:** `app_users` (profile linkage).
- **Security:** secure cookies, CSRF protection, session expiry.
- **Tests:** unauthenticated and cross-user access tests.

## M-09 `persistence` (I)

- **Responsibility:** repositories, transactions, migrations.
- **Owned data:** schema itself. **Public interface:** repository interfaces consumed by use-cases.
- **Security:** parameterised queries only; per-query ownership predicates.
- **Tests:** migration from empty DB on forward-only schema; constraint tests; transactional rollback on migration failure; disposable databases for test cleanup.

## M-10 `web` (UI + HTTP edge) (I)

- **Responsibility:** pages, forms, route handlers (thin), error mapping, rate limiting hooks.
- **Dependencies:** use-cases only. **No** arithmetic on money, **no** direct DB access.
- **Tests:** component tests, API tests, E2E (doc 12).

## M-11 `ops` (I)

- **Responsibility:** logging, correlation IDs, error tracking, audit log writer (allow-list mapper), scheduled entry points (webhook sweeper, reconciliation/expiry, deletion purge, idempotency-key purge), stuck-event and invariant monitors (doc 08 §5.11), Rule Pack publish script.
- **Owned data:** `audit_log`.
- **Security:** audit log is append-only; admin entry points are not publicly routable (**OPEN** mechanism, FR-023).

## M-12 `lifecycle` (A)

- **Responsibility:** two-phase deletion of cases and accounts and the purge sweeper (doc 06 §8): phase 1 (hide, revoke entitlements, expire unpaid orders, refuse while a payment is in flight), phase 2 (durable, retryable purge orchestration to delete external dossier objects via `DossierStoragePort`, delete content rows, redact payment PII, remove or tombstone the user row, delete the IdP identity), plus the deletion ledger write.
- **Inputs:** authenticated `userId`, `caseId`, `acknowledgePaidLoss`. **Outputs:** `202` result; domain events `cases.deletion.*`, `accounts.deletion.*`.
- **Owned data:** the `status`, `deletion_requested_at`, `purge_attempts`, `purge_last_error` columns on `app_users` and `business_cases`; no other table.
- **Dependencies:** `domain`; persistence (purge role); storage port; `auth` adapter (identity deletion); reads `orders` through `payments` public interfaces and obeys the lock order.
- **Public interface:** `requestCaseDeletion`, `requestAccountDeletion`, `runPurge` (sweeper entry point).
- **Errors:** `ERR-LIFE-001`, `ERR-LIFE-002`; purge failures set `purge_last_error` and are retried.
- **Security:** only the owner can request; deletion never runs from the webhook path; purge role is the only role allowed to `DELETE` immutable content tables (doc 06 §5); no PII in audit rows or logs.
- **Tests:** doc 12 §5 deletion suite: phase-1 atomicity, in-flight payment refusal, FK validity after purge, idempotent resumable purge, tombstone integrity, no resurrection after restore ledger replay.

## Domain vs infrastructure summary

| Domain / application logic | Infrastructure integrations |
|---|---|
| `domain`, `calc-engine`, `rules` (schema/selection), `cases`, `lifecycle` rules, dossier assembly, `payments` state machines and `settleCapture` decision logic | `auth`, `persistence`, PayPal adapter, LLM adapter, PDF renderer, storage adapter, logging, schedulers |
