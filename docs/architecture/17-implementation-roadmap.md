# 17 — Implementation Roadmap

**Governs implementation order.** STEP-001 through STEP-004 have implementations in the repository; formal acceptance and verification status are tracked separately in `docs/DESIGN.md`. Subsequent roadmap steps require explicit repository-owner authorization. The technical roadmap itself remains authoritative. Commands are intended conventions (doc 14) and are verified as each step establishes them.

Related: [02](02-product-scope-and-requirements.md), [12](12-testing-and-ai-evaluation.md), [22](22-definition-of-done.md), [Product Strategy](../product-strategy.md), [Master Product Roadmap](../product-roadmap.md).

> **Product Alignment Note (2026-12-21, `ADR-028` Accepted):** `STEP-001`–`STEP-024` implement the `CALCULATE` core (`UNDERWRITE` engineering programme) and historical payments schema (`ADR-018`). `STEP-025` target scope is revised to **Subscription-First Commercial Foundation** (`Free`, `Creator`, `Publisher`; monthly/annual billing; one-time purchases prohibited). `STEP-026`–`STEP-039` deliver subscription onboarding, policy, multi-provider recurring billing (India UPI AutoPay + International PayPal Subscriptions), shared entitlement/metering enforcement, reconciliation, and retirement of legacy PayPal Orders v2 code. `STEP-040`–`STEP-043` cover data lifecycle, security hardening, observability/restore, and initial release readiness. `STEP-044`–`STEP-067` define the remaining `CALCULATE` enhancements, the `DISCOVER`, `VALIDATE`, `CREATE`, `PRODUCE`, and `OPTIMISE` product programmes, and the final production-readiness & launch gates.

## Rules for every step

- Small enough to implement, test, review, and commit independently (one conventional commit or PR).
- Definition of Done (doc 22) applies; `docs/DESIGN.md` is updated at the end of **every** step.
- A step may not introduce anything on the exclusion list (doc 02 §6).
- If a step exposes an architecture change, update the owning doc and ADR first.

## Phases

| Phase | Goal | Steps |
|---|---|---|
| P0 | Foundations | 001–003 |
| P1 | Deterministic core | 004–009 |
| P2 | Persistence and identity | 010–014 |
| P3 | Product surface (calc flow) | 015–018 |
| P4 | AI memo | 019–021 |
| P5 | Dossier export | 022–023 |
| P6 | Legacy one-time payments schema (historical `ADR-018`) | 024 |
| P6S | Subscription-first commercial foundation, multi-provider recurring billing & legacy retirement (`ADR-028` / `ADR-027`) | 025–039 |
| P7 | Data lifecycle, security hardening, observability/restore & initial release gate | 040–043 |
| P8 | `CALCULATE` remaining enhancements (official Rule Packs & production AI) | 044–045 |

> **Dependency Clarification (`STEP-043` / `STEP-044` / `STEP-045`):** `STEP-044` (P8) depends on `013`, `018`, `OQ-005`, and `OQ-006`, so its implementation and technical verification can proceed independently of deferred payment steps (`P6S` `026`–`039`). `STEP-043` (P7 initial release gate) explicitly requires `STEP-039`, `STEP-040`–`042`, and `STEP-044` (no `TEST_*` Rule Packs in production). `STEP-045` remains separately dependent on `021`, `035`, and `ADR-017`.
| P9 | `DISCOVER` pillar programme | 046–048 |
| P10 | `VALIDATE` pillar programme | 049–051 |
| P11 | `CREATE` pillar programme | 052–055 |
| P12 | `PRODUCE` pillar programme | 056–059 |
| P13 | `OPTIMISE` pillar programme | 060–062 |
| P14 | Production-readiness, compliance & final launch gates | 063–067 |

Optional gate before P6 (recommended): run the concierge validation experiment (OQ-008, H-2). P0–P5 are useful even if billing is deferred. **0.3.0 changes:** capture became its own step (026), webhooks moved to 027, export gating 028, reconciliation 029, deletion lifecycle 030 (previously inside hardening), hardening/observability/release became 031–033; `audit_log` moved into STEP-010 and the checkout UI now depends on STEP-022. **0.4.0 Subscription-Only Pivot (2026-12-15, `ADR-027`):** `STEP-001`–`STEP-025` remain untouched in numbering and history. The unimplemented one-time Orders v2 drafts (`STEP-026` Canonical capture, `STEP-027` Orders v2 webhooks, `STEP-028` One-time export gating, `STEP-029` One-time reconciliation) are superseded before implementation and replaced by the 14-step subscription-only sequence `STEP-026`–`STEP-039`, with Phase 7 (`Data lifecycle`, `Hardening`, `Observability/restore`, `Release readiness`) slotted at `STEP-040`–`STEP-043`.

## Steps

Each step lists: Objective · Scope · Depends on · Files expected · Acceptance · Tests · Verify · Exit · Docs.

### STEP-001 Project scaffolding
- **Objective:** repo skeleton that builds, lints, tests (one trivial test), and runs.
- **Scope:** pnpm workspace; TypeScript strict; Next.js app shell (empty home page); lint/format; test runner; `AGENTS.md`, `docs/DESIGN.md` (initial), `.env.example`, `.gitattributes`, `.nvmrc`; CI workflow running typecheck/lint/test/build. Resolves ADR-002 details (versions).
- **Depends on:** owner approval of this package.
- **Files:** root configs, `apps/web/**`, `packages/*/package.json` stubs, `.github/workflows/ci.yml` (CI vendor OPEN), `docs/DESIGN.md`, `AGENTS.md`.
- **Acceptance:** fresh clone → install → `dev`, `typecheck`, `lint`, `test`, `build` all succeed; docs in 14 corrected to real commands.
- **Tests:** smoke test; CI green.
- **Verify:** `pnpm install && pnpm typecheck && pnpm lint && pnpm test && pnpm build` `[UNVERIFIED]`.
- **Exit:** CI green on main; doc 14 updated with verified commands.
- **Docs:** DESIGN.md, 14, 18 (ADR-002 → Accepted if owner agrees).

### STEP-002 Docs and boundary tooling
- **Objective:** enforce architecture mechanically.
- **Scope:** import-boundary lint rules (doc 03 §3); docs check script (23 files present, links resolve); commit conventions.
- **Depends:** 001. **Files:** lint config, `scripts/docs-check.*`, CI.
- **Acceptance:** violating import fails CI; missing doc fails CI. **Tests:** deliberate-violation fixtures. **Exit:** gates active. **Docs:** DESIGN.md, 22.

### STEP-003 Domain primitives
- **Objective:** `domain` package: Money, currency, provenance, branded ids, errors.
- **Scope:** minor-unit integer money, currency-mismatch rejection, overflow guards, canonical JSON + hashing util.
- **Depends:** 001–002. **Files:** `packages/domain/**`.
- **Acceptance:** NFR-001 prerequisites; ADR-005 decided. **Tests:** unit + property. **Exit:** ≥95% coverage. **Docs:** DESIGN.md, 18.

### STEP-004 Rule Pack schema and loader (synthetic)
- **Objective:** `rules` package with schema, validation, selection by date.
- **Scope:** schema; `TEST_*` synthetic packs; content hash; **no real marketplace values**.
- **Depends:** 003. **Files:** `packages/rules/**`, `fixtures/rules/**`.
- **Acceptance:** invalid packs rejected; selection edge dates tested. **Tests:** unit. **Exit:** schema frozen v1 (ADR-006). **Docs:** 06, 18.

### STEP-005 Engine: per-unit economics
- **Status:** Previously accepted by repository owner (see `docs/DESIGN.md`).
- **Objective:** royalty/unit contribution under a rule pack, with trace.
- **Scope:** pure functions, rounding policy implementation per pack.
- **Depends:** 003–004. **Files:** `packages/calc-engine/**`, golden fixtures.
- **Acceptance:** golden + boundary + rounding tests pass; independently derived expected values. **Tests:** doc 12 §3 (1–3,6). **Exit:** 100% branch coverage. **Docs:** DESIGN.md.

### STEP-006 Engine: scenarios and totals
- **Status:** Previously accepted by repository owner (see `docs/DESIGN.md`).
- **Scope:** low/base/high totals; scenario param validation; ordering properties. **Depends:** 005. **Tests:** golden + property. **Exit:** determinism test green. **Docs:** DESIGN.md.

### STEP-007 Engine: break-even
- **Status:** Previously accepted by repository owner (see `docs/DESIGN.md`).
- **Scope:** units/revenue, unreachable case, ceiling semantics. **Depends:** 006. **Tests:** exact-integer, zero/negative contribution boundaries. **Exit:** 100% branch. **Docs:** DESIGN.md.

### STEP-008 Engine: sensitivity
- **Status:** Previously accepted by repository owner (see `docs/DESIGN.md`).
- **Scope:** declared drivers, perturbation sizes recorded, ranking with deterministic tie-break. **Depends:** 006. **Tests:** analytic sign checks, tie cases. **Exit:** reproducible. **Docs:** DESIGN.md.

### STEP-009 Differential reference check
- **Scope:** independent reference implementation/spreadsheet cross-check, mutation testing setup. **Depends:** 005–008. **Exit:** differential test in CI. **Docs:** 12 updated with real tool names.

### STEP-010 Database foundation
- **Scope:** local Postgres, migration tool (ADR-015), migration 001: `app_users` (with `status`, tombstone columns and `CHECK` of doc 06), `business_cases` (with `status` incl. `pending_deletion`), `case_revisions`, `evidence_items`, `rule_packs`, `calculation_runs`, **`audit_log`** (with its allow-list writer, needed by STEPs 012 and 013) and the immutability triggers/privileges, including the purge role of doc 06 §5. **Depends:** 003–004. **Files:** `packages/persistence/**`. **Tests:** migrate-from-empty, constraint tests, immutability tests. **Exit:** CI runs DB tests. **Docs:** 06, 14, DESIGN.md.

### STEP-011 Identity and sessions
- **Status:** Implementation complete; awaiting formal owner review (see `docs/DESIGN.md`).
- **Scope:** IdP integration (ADR-011), `currentUser()`, CSRF, route guards. **Depends:** 010. **Tests:** unauthenticated/cross-user. **Exit:** authz test harness exists. **Docs:** 11, 18.

### STEP-012 Case and revision use-cases + API
- **Status:** Formally accepted by repository owner on 2026-11-28 (see `docs/DESIGN.md`).
- **Scope:** EP-001…EP-008, validation schemas, idempotency table + middleware, error contract; **case deletion (EP-005) in the two-phase shape** (phase 1 hide to `pending_deletion` with 404 everywhere, resumable purge of the content tables existing at this point; see Deletion implementation staging). **Depends:** 010–011. **Tests:** API contract + ownership matrix. **Exit:** ERR codes implemented as in doc 07. **Docs:** 07 reconciled with reality, DESIGN.md.

### STEP-013 Calculation use-case + API
- **Status:** Implementation complete and verified; awaiting formal owner review (see `docs/DESIGN.md`; `ADR-023`–`ADR-026` Accepted 2026-11-28).
- **Scope:** EP-009, EP-010, EP-014; Migration 003 (`rule_packs` selection columns, `calculation_runs.request_params_hash`, immutable `revision_rule_pack_selections`); store run + trace + canonical `results_hash`; least-privilege operator Rule Pack publishing (`nimphy_operator`, `nimphy_rule_publisher`, `nimphy_publish_rule_pack`) with privileged post-Migration-003 ownership transfer and fail-closed verification (no `EXECUTE` for `nimphy_operator` before transfer). **Depends:** 005–008, 012. **Tests:** run reproducibility; natural idempotency and concurrency convergence; `listPrice` equality and strict `sensitivityDrivers` validation; runs and selections immutable; operator publishing least privilege and pre-transfer denial. **Exit:** same `(revisionId, engineVersion, requestParamsHash)` ⇒ HTTP 200 with identical `runId` and `results_hash`. **Docs:** 06, 07, 11, 18, DESIGN.md.

### STEP-014 Structured logging and audit mapper hardening
- **Status:** Accepted / Complete — Formally accepted by repository owner on 2026-11-29 (see `docs/DESIGN.md`).
- **Scope:** correlation ids, log scrubbing, allow-list audit mapper tests (the `audit_log` table itself ships in STEP-010). **Depends:** 010. **Tests:** no-secret-in-logs test. **Docs:** 11, 13.

### STEP-015 UI shell and design tokens
- **Status:** Accepted / Complete — Formally accepted by repository owner on 2026-11-30 (see `docs/DESIGN.md`).
- **Scope:** layout, primitives, `ProvenanceBadge`, `DisclaimerBanner`, a11y baseline. **Depends:** 001. **Tests:** component + axe checks. **Docs:** 10, DESIGN.md.

### STEP-016 Case list/create and input form
- **Scope:** pages `/cases`, `/cases/new`, `/cases/[id]/inputs`, MoneyInput util, provenance selectors. **Depends:** 012, 015. **Tests:** form validation parity with server; E2E happy path. **Docs:** 10.

### STEP-017 Evidence UI
- **Scope:** attach/list evidence; missing-evidence list. **Depends:** 016. **Tests:** E2E. **Docs:** 10.

### STEP-018 Results UI
- **Scope:** scenario tables, break-even, sensitivity, trace viewer, rule pack chip. **Depends:** 013, 016. **Tests:** E2E + a11y; UI shows server-formatted values only. **Exit:** first end-to-end non-AI flow demonstrable. **Docs:** 10, 21 (update implemented list).

### STEP-019 LLM port and fake provider
- **Scope:** `LlmPort`, fake adapter, context builder with number tokens, prompt v1 files. **Depends:** 013. **Tests:** context-building unit tests. **Docs:** 09.

### STEP-020 Memo validator
- **Scope:** schema, number-grounding, prohibited-language, coverage checks. **Depends:** 019. **Tests:** exhaustive validator unit tests incl. injection strings. **Exit:** validator rejects all adversarial fixtures. **Docs:** 09, 12.

### STEP-021 Memo persistence, API + UI, budgets, and evaluation harness
- **Scope:** migration for `memos` and `ai_invocations`; EP-011/012, ADR-017 interim guard (`FakeLlmAdapter` restricted to development and automated tests; production AI generation disabled until a production provider is evaluated and explicitly approved), budget caps, evaluation harness + dataset v1. **Depends:** 020. **Tests:** eval gates (doc 12 §9). **Exit:** eval report stored. **Docs:** 09, 12, 16 (measured tokens).

### STEP-022 Dossier assembly (Markdown)
- **Scope:** migration for `dossiers`; `documents` assembly, rendering, hash, EP-013 preview, disclaimers. **Depends:** 013, 021. **Tests:** snapshot; paid content absent from preview. **Docs:** DESIGN.md.

### STEP-023 PDF rendering and object storage foundation
- **Status:** **Implemented and verified** (`ADR-012` and `ADR-013` Accepted on 2026-12-12; implemented on 2026-12-12).
- **Scope:** implement `PdfPort` (PDFKit in server-side adapter; `@nimphy/documents` remains pure depending only on `@nimphy/domain`; locally bundled licensed fonts; Unicode support; deterministic metadata recording renderer and font bundle versions; controlled timestamps; zero HTML interpretation, remote resources, browser rendering, or outbound network access; verify Node.js 24 and Next.js production build compatibility) and `DossierStoragePort` (official AWS SDK v3 with configurable endpoints; RustFS optional local Docker dev; AWS S3 future production in a separate Nimphy AWS account; no AWS resources, buckets, credentials, or cloud spending in STEP-023); Migration `006` for `dossier_artifacts` storing canonical `DossierDocument` serialization and rendered PDF bytes with distinct object keys, SHA-256 byte hashes, byte lengths, and content types (without overloading `dossiers.storage_key`; PostgreSQL authoritative); and **durable, retryable external-object deletion handling** for STEP-023 dossier and PDF artifacts when a case is purged (deleting external objects before the PostgreSQL row delete so authoritative keys remain known, recording `purge_last_error`/`purge_attempts` on failure, and preserving database/object-storage consistency and crash recoverability). **Boundaries:** full paid PDF downloads and `EP-019` remain STEP-028; no payments or entitlement implementation; STEP-030 may extend or generalize stored-file deletion for later capabilities. **Tests:** PDF text/Unicode/metadata/determinism assertions, XSS/injection payload tests, zero network, Node.js 24 + Next.js production build verification, dual-artifact storage/hash integrity tests, and durable, retryable artifact purge and crash-recovery tests. **Docs:** 05, 06, 07, 11, 13, 15, 16, 17, 18, DESIGN.md.

### STEP-024 Payments schema and pure state machines (no PayPal calls yet)
- **Status:** **Implemented and verified** (`ADR-018` Accepted / `OQ-007` Closed on 2026-12-13; implemented on 2026-12-13; audited and verified on 2026-12-14).
- **Objective:** the payment data model and decision logic, testable without PayPal.
- **Scope:** migration for `price_points`, `orders`, `payment_events`, `entitlements` exactly as doc 06 §4 (statuses, partial unique indexes, `CHECK`s, `RESTRICT`/`SET NULL` links); pure order-transition table and `settleCapture` decision function (doc 08 §4, §6); webhook claim/lease SQL (doc 08 §5.4); case-deletion guards added to STEP-012's delete use-case (`ERR-LIFE-001`/`002`, phase-1 revocation and order expiry).
- **Depends on:** 010, 012 (cases and `business_cases` deletion status), 014. **Files:** `packages/payments/**`, `packages/persistence/migrations/**`.
- **Acceptance:** every transition in doc 08 §6 allowed or rejected exactly as tabled; one entitlement per order and one open order per case enforced by the database; entitlement `CHECK` blocks purging a case with an active entitlement; FK behaviour matches doc 06 §6.
- **Tests:** transition-table tests, property test over evidence interleavings (doc 08 §10), constraint tests, claim/lease tests under concurrency, lock-order test. **Verify:** `pnpm test:db`. **Exit:** pure logic at 100% branch coverage. **Docs:** 06, 08, DESIGN.md.
- **Decision gate:** ADR-018 (entitlement scope, refund policy) **Accepted on 2026-12-13** (OQ-007 Closed: per-case `dossier_export`, revoke on refund/reversal/case deletion, `acknowledgePaidLoss = true` required on paid case deletion, `settleCapture`-only grant).

### STEP-025 Subscription-First Commercial Foundation (Revised Target Scope)
- **Step ID and title:** `STEP-025` — Subscription-First Commercial Foundation
- **Programme/pillar:** Commercial & Monetisation Layer (Cross-Cutting)
- **Status and release gate:** **Implemented & Verified (`ADR-028`, 2026-12-21).** *(Historical Note: An earlier unapproved PayPal Orders v2 one-time checkout implementation exists in the working tree; its customer-facing UI and server-side API endpoints `EP-015`/`EP-016`/`EP-017` are disabled with `410 ERR-PAY-006`, while legacy implementation files, migrations, and historical order records are preserved for `STEP-038` retirement.)*
- **Scope Adjustment Note (Reconciled 2026-12-21):** The original `ADR-027` roadmap assigned all subscription schema work to `STEP-028` and all provider contracts/fake adapters to `STEP-029`. During `STEP-025` implementation, a minimal subscription foundation (`008_subscription_foundation.sql` for `subscription_plans`, `subscriptions`, `subscription_entitlements`, `PgSubscriptionRepository`, `SubscriptionProviderPort`, and `FakeSubscriptionProviderAdapter`) was pulled forward into `STEP-025` to back server-authoritative plan/entitlement endpoints. Migration `008_subscription_foundation.sql` is preserved forward-only; remaining schema expansion (`recurring_payments`, `settlement_records`, generalized `webhook_events`) stays in `STEP-028` (new migration `009`), and remaining provider-contract hardening, contract tests, and provider-neutral utility extraction stay in `STEP-029`. Production provider integrations (`STEP-030`/`STEP-031`) are **not** implemented.
- **Customer problem and expected outcome:** Customers need transparent, provider-independent subscription plans (`Free`, `Creator`, `Publisher`) with meaningful `Free` access to `CALCULATE` and clear entitlement boundaries, without one-time per-dossier friction.
- **Objective:** Establish the core subscription-first commercial domain, three-plan catalogue, minimal subscription/entitlement persistence, shared entitlement/access architecture, and initial provider abstraction before regional PSP integrations.
- **Scope (Implemented in STEP-025):**
  - Three-plan catalogue (`Free`, `Creator`, `Publisher`) with monthly and annual billing definitions for paid plans (`Creator`, `Publisher`) — exact prices and quotas left as `pending_policy` (`OQ-015`), with explicit server-authoritative gate (`NIMPHY_FREE_QUOTA_POLICY_STATUS=configured` + `NIMPHY_FREE_CALCULATION_LIMIT`) and explicit period-vs-lifetime separation (`periodStatus`).
  - Subscription domain contracts, 11-state lifecycle (`evaluateSubscriptionTransition` with safe unknown-status rejection), & provider-independent subscription records in `@nimphy/payments` (pure TypeScript depending only on `@nimphy/domain`).
  - Shared entitlement and plan-access architecture (`resolveSubscriptionEntitlements` / `evaluateCalculationQuotaAccess`) decoupling all six pillars from billing providers, plus read-only compatibility for historical `ADR-018` per-case entitlements.
  - Initial provider abstraction (`SubscriptionProviderPort` + deterministic `FakeSubscriptionProviderAdapter`).
  - Forward-only Migration `008_subscription_foundation.sql` (`subscription_plans`, `subscriptions`, `subscription_entitlements`) and `PgSubscriptionRepository`.
  - Server-authoritative endpoints `GET /api/v1/plans`, `GET /api/v1/subscriptions/me`, idempotency-before-quota ordering in `runCalculationUseCase`, `SubscriptionPlanStatusPanel` UI, and server-side disabling (`410 ERR-PAY-006`) of legacy one-time purchase endpoints (`EP-015`, `EP-016`, `EP-017`).
- **Explicit non-goals:** Live India UPI AutoPay or International PayPal Subscriptions HTTP integrations (`STEP-030`, `STEP-031`), production webhooks (`STEP-033`), inventing prices/quotas (`STEP-027`), or introducing any one-time purchase / pay-per-export products (`ADR-028`).
- **Dependencies:** `024`, `022`, `016`, `ADR-028`.
- **Architecture and ADR references:** `doc 03`, `doc 05` (`M-07`), `doc 08` (§12–§16), `ADR-027` (`Proposed`), `ADR-028` (`Accepted`).
- **Domain and data considerations:** Provider-independent `PlanTier` (`free`, `creator`, `publisher`), `BillingInterval` (`monthly`, `annual`), `SubscriptionStatus`, and `EntitlementGrant` types; money in integer minor units + ISO-4217 currency (`ADR-005`).
- **Security and privacy requirements:** Server-authoritative plan/quota enforcement (`P-05`, `P-06`); zero client-trusted entitlement flags (`INV-13`); no secrets in client bundles.
- **AI and evidence requirements:** Hooks for metering AI memo usage against plan allowances (`P-08`) without coupling `@nimphy/ai` to `@nimphy/payments`.
- **API and frontend scope:** Server-authoritative plan catalogue endpoint (`GET /api/v1/plans`), subscription-aware entitlement status endpoint, and plan-aware UI gating (`Free` vs `Creator` vs `Publisher`).
- **Tests:** Unit tests for three-plan catalogue, entitlement resolution, quota enforcement, and subscription lifecycle foundations; integration & regression tests verifying zero one-time checkout assumptions.
- **Documentation and beginner-to-advanced learning deliverables:** Update `docs/DESIGN.md`, `doc 05`, `doc 07`, `doc 08`, `prompts/step-25.md`, `learning/{implementation,interviews,notes}/step-25-*`.
- **Acceptance criteria:** All six pillars can query one shared entitlement system; `Free`, `Creator`, and `Publisher` plans are represented server-side with monthly/annual paid intervals; zero provider-specific billing logic leaks into product modules.
- **Definition of done:** `doc 22` §§1–5, 7–9, 11–12 satisfied; `pnpm typecheck`, `pnpm lint`, `pnpm arch:check`, `pnpm test` green.

---

### Superseded One-Time Drafts (Not Implemented)
The prior unimplemented Phase 6 drafts (`STEP-026` Canonical capture `EP-023`, `STEP-027` Orders v2 webhook inbox, `STEP-028` One-time export gating, `STEP-029` One-time reconciliation) are **superseded** by `ADR-027` (2026-12-15) and replaced by `STEP-026`–`STEP-039` below.

**STEP-025 Component Disposition across `STEP-026`–`STEP-039`:**
- **Provider-Neutral Infrastructure (Extracted in `STEP-029`):** `PaymentError` base + `PaymentConfigError` + `redactString`, pure `computeUuidV5` (`packages/payments/src/paypal/uuidv5.ts`), generic `fetchWithTimeout` helper, `webhook-backoff.ts`, and `payment-event-claim.ts` (`FOR UPDATE SKIP LOCKED` inbox pattern).
- **PayPal-Specific Infrastructure (Retained in PayPal module, not forced onto UPI AutoPay PSPs):** `PayPalAuthError`/`PayPalUnavailableError`/`PayPalRequestRejectedError`/`PayPalResponseInvalidError`, `NIMPHY_PAYPAL_REQUEST_NAMESPACE`/`PAYPAL_REQUEST_ID_MAX_LENGTH`/`derivePayPal*RequestId`, `PayPalSandboxAdapter` OAuth2 single-flight token cache + 401 refresh-and-retry + `sanitizePayPalErrorMetadata`, and `verifyWebhookSignature` (`/v1/notifications/verify-webhook-signature`).
- **Legacy-Only (Preserved):** `orders`, `price_points`, `entitlements` (per-case), `order-state-machine.ts`, `settle-capture.ts`, `PgOrderRepository`, Orders v2 `createOrder`/`getOrder`/`captureOrder`.
- **Retired in `STEP-038`:** `EP-015`, `EP-016`, `DossierCheckoutPanel` (while keeping historical order/entitlement read access and prohibiting newly marketing one-time checkout after cutover).

---

### STEP-026 Provider onboarding and eligibility confirmation (External Gate — Research & Checklist Complete 2026-12-22; External KYC Pending)
- **Objective & Scope:** **Provider-onboarding and eligibility gate (not an application-code implementation step).** Complete external merchant KYC/onboarding and confirm live API eligibility for India UPI AutoPay (evaluating **Cashfree** vs **Razorpay** for individual-operated business under RBI's April 21, 2026 *Digital Payments – E-mandate Framework, 2026*, `Id=13374`) and International recurring subscriptions (evaluating **PayPal Subscriptions**, **Razorpay International Recurring Cards**, and **Cashfree International Recurring Cards** conditionally, including INR non-support on PayPal, RBI Purpose Code via CA/bank, FIRA/e-FIRS, BN-code/partner approval check, and account-specific underwriting). **Research & Decision-Gate Status (2026-12-22):** Evidence-backed eligibility report, domestic UPI AutoPay comparison (identifying Cashfree's `upi-autopay` `YEAR` vs `faq` omission discrepancy and `1+3` / 4-attempt hourly retry policy vs 9-retry marketing claim), three-way international recurring-card comparison, RBI/NPCI regulatory analysis, owner onboarding checklist, and draft outreach emails are complete in [step-026-provider-eligibility-report.md](../step-026-provider-eligibility-report.md); external owner KYC and written provider confirmations remain pending before `STEP-030`/`STEP-031`.
- **External Owner Actions Required Before `STEP-030` & `STEP-031`:**
  - *Before `STEP-030` (India UPI AutoPay):* Complete individual/sole-proprietor KYC with the chosen PSP; publish required live website policy pages (pricing, Terms, Privacy, Refund/Cancellation Policy, contact details); obtain written/sandbox confirmation of merchant-account enablement, mandate-registration conditions, mandate-auth QR support (if desired), and exact retry policy (confirming Cashfree's default API policy of up to three retries for eligible temporary failures vs its broader marketing claim of up to nine retries—without hard-coding nine retries—or Razorpay smart-retry settings).
  - *Before `STEP-031` (International Recurring Subscriptions — `ADR-029` `Accepted` 2026-12-29):* Follow `ADR-029`'s **Direct PSP first, Paddle Merchant of Record fallback** evaluation sequence (`1.` **Cashfree International** priority 1; `2.` **Razorpay International** in parallel; `3.` **Paddle Billing** MoR fallback; `4.` **PayPal Subscriptions** optional future only with written production approval; `5.` **Lemon Squeezy** disqualified). Obtain written confirmations for the 9 gates in [step-031-international-provider-disposition.md](../step-031-international-provider-disposition.md) before authorizing any adapter.
- **Explicit Non-Goals:** Writing application payment code, database migrations, inventing merchant rates/approvals, or storing live credentials in the repo.
- **Dependencies:** `025`, `ADR-027`.
- **Exact Acceptance Criteria:** Written provider-eligibility matrix signed off by owner; India PSP selected (Cashfree or Razorpay) with UPI AutoPay mandate capability confirmed in writing/sandbox; PayPal Subscriptions eligibility either confirmed or international subscription sales explicitly deferred to a later gate/alternative PSP.
- **Required Tests:** Manual sandbox credential smoke test (OAuth / API key) outside repo; no automated code tests required.
- **Documentation & Learning Deliverables:** Update doc 08 §14, `OQ-018`, `docs/DESIGN.md`, `prompts/step-026.md`, `learning/{implementation,interviews,notes}/step-026-provider-onboarding.md`.

### STEP-027 Final subscription product and entitlement policy (Policy Package Complete 2026-12-22; Owner Approval Pending)
- **Objective & Scope:** Ratify all unresolved owner decisions in `OQ-015`–`OQ-017`: `Free`/`Creator`/`Publisher` capability boundaries & quotas, USD monthly base pricing (with **owner-confirmed 11-month / 8.33% "1 month free" annual billing rule, `OQ-015-05`**), regional currency routing (`OQ-015-04`), operational FX decisions under the **owner-confirmed dynamic USD-to-INR derivation (`OQ-015-03`)** (authoritative FX source, rate freshness/quote validity, INR rounding, outage fallback, and any FX-based repricing of existing subscriptions), usage limits/quotas, cross-case dossier export scope, trial policy, UTC billing-period boundaries, retry/grace-period durations, cancellation timing, upgrade/downgrade proration, refund policy, account-deletion interaction, and historical one-time purchaser treatment. **Policy Package Status (2026-12-22; Updated 2026-12-23):** Market research, unit economics, six-pillar capability matrix, live USD/INR conversion & recurring-stability rules, lifecycle proposals, and the 25-item Owner Decision Register (`OQ-015-03` and `OQ-015-05` confirmed; 23 items pending) are complete in [step-027-subscription-commercial-policy.md](../step-027-subscription-commercial-policy.md); **awaiting explicit owner approval** on the remaining open decisions before `OQ-015`–`OQ-017` can be closed or `ADR-027` marked `Accepted`.
- **Explicit Non-Goals:** Implementing billing code or guessing prices/quotas/tax rates.
- **Dependencies:** `026`, `ADR-027`.
- **Exact Acceptance Criteria:** `OQ-015`, `OQ-016`, `OQ-017` closed with explicit owner sign-off; `ADR-027` updated to `Accepted`; `price_points`/plan catalog requirements specified.
- **Required Tests:** `pnpm docs:check` passes; policy consistency review against `ADR-018` and `ADR-021`.
- **Documentation & Learning Deliverables:** Update doc 02, doc 08 §16, `ADR-027`, `docs/DESIGN.md`, `prompts/step-27.md`, `learning/{implementation,interviews,notes}/step-27-*.md`.

### STEP-028 Subscription domain and persistence model (Remaining Schema Expansion)
- **Status:** **Implemented & Verified (`2026-12-23`).**
- **Objective & Scope:** Implement pure recurring-payment and settlement state machines in `@nimphy/payments` (zero I/O, depending only on `@nimphy/domain`) and a new forward-only Migration `009` (expected version `009`, extending `008_subscription_foundation.sql` without renaming or rewriting `008`) for `recurring_payments`, `settlement_records`, and generalized `webhook_events` / provider-scoped inbox, without modifying historical `orders`/`entitlements` semantics.
- **Explicit Non-Goals:** Calling live PSP APIs, building checkout UI, rewriting `008_subscription_foundation.sql`, or altering historical `007_payments_schema.sql` rows.
- **Dependencies:** `024`, `025`, `027`.
- **Exact Acceptance Criteria:** Recurring Payment and Merchant Settlement state machines enforced in pure TypeScript + DB `CHECK`/constraints; least-privilege `nimphy_app`/`nimphy_purge` grants applied; `RESTRICT`/`SET NULL` deletion links verified.
- **Required Tests:** 100% branch coverage on pure recurring-payment/settlement state machines; `pnpm test:db` migration, constraint, immutability, and concurrency tests.
- **Documentation & Learning Deliverables:** Update doc 06, doc 08, `docs/DESIGN.md`, `prompts/step-028.md`, `learning/{implementation,interviews,notes}/step-028-subscription-domain-schema.md`.

### STEP-029 Reusable provider contracts, hardening and utilities
- **Status:** **Implemented & Verified (`2026-12-24`).**
- **Objective & Scope:** Harden `SubscriptionProviderPort` (introduced initially in `STEP-025`) with full contract tests, extract genuinely provider-neutral utilities (`PaymentError` base + `PaymentConfigError` + `redactString`, generic `computeUuidV5` utility, generic `fetchWithTimeout` helper, `webhook-backoff.ts`) while keeping PayPal-specific protocol details (OAuth2 single-flight cache, `/v1/notifications/verify-webhook-signature`, `NIMPHY_PAYPAL_REQUEST_NAMESPACE` / `PayPal-Request-Id` derivation, and PayPal error mapping) isolated in the PayPal module, and build provider-specific deterministic fake adapters for India UPI AutoPay and PayPal Subscriptions without forcing heterogeneous provider protocols into one implementation.
- **Explicit Non-Goals:** Live PSP HTTP calls (`STEP-030`/`STEP-031`), UI components (`STEP-032`), or deleting legacy Orders v2 files yet (`STEP-038`).
- **Dependencies:** `025`, `028`.
- **Exact Acceptance Criteria:** `@nimphy/payments` remains strictly dependent on `@nimphy/domain` only; fake adapters support idempotent replays, mandate revocation, payment failure, and settlement lag simulation.
- **Required Tests:** Unit tests for port contracts, UUIDv5 key derivation, error redaction, and fake adapter state/failure modes.
- **Documentation & Learning Deliverables:** Update doc 05, doc 08 §12, `docs/DESIGN.md`, `prompts/step-029.md`, `learning/{implementation,interviews,notes}/step-029-provider-contracts.md`.

### STEP-030 Indian UPI AutoPay integration
- **Status:** **Sandbox implementation (`2026-12-26`) and sandbox API verification (`2026-12-28`–`2026-12-29`) completed; residual validation outstanding.** *(Supersedes the `2026-12-26` baseline note that sandbox smoke tests were pending credentials; see [step-30-implementation.md](../../learning/implementation/step-30-implementation.md) and [step-30-notes.md](../../learning/notes/step-30-notes.md).)*
  - **Sandbox API Evidence (`2026-12-28`–`2026-12-29`):** Cashfree sandbox plan creation (`nimphy_creator_monthly_inr_19900`) and subscription creation succeeded; UPI Collect (`nimphy_sub_cb82ebc56a8354b1853ded1c`) was exercised through the sandbox simulator as historical evidence only; separate desktop Hosted Checkout QR authorization (`nimphy_sub_df2653b37950535e810b5f2f`, `channel: qrcode`) was exercised through Cashfree's Sandbox Simulate API (`POST /pg/simulate`), and server-side `GET /pg/subscriptions/{id}` confirmed `ACTIVE` subscription and authorization status. The desktop QR was **not** physically scanned with a real bank/UPI app, and `authorization_amount_refund: true` does **not** prove actual refund completion.
  - **Non-Blocking Gate Note:** Residual `STEP-030` validation tasks do **not** block `STEP-031` research and evaluation. Production eligibility and activation remain gated on `OQ-018` / `STEP-026`.
  - **STEP-030 Carry-Forward Checklist:**
    - **A. Real-device UPI authorization:** `[ ]` Arrange controlled test after provider approval/activation; `[ ]` Test desktop Hosted Checkout QR with a real supported UPI app; `[ ]` Verify authorization via Cashfree server-side subscription API; `[ ]` Test mobile UPI Intent separately where practical (record test date and non-sensitive provider evidence).
    - **B. ₹1 authorization refund:** `[ ]` Inspect Cashfree Merchant Dashboard or receive verified `SUBSCRIPTION_REFUND_STATUS` webhook; `[ ]` Record actual refund ID, amount, currency, status, and verification evidence; `[ ]` Confirm actual refund completion (keep open until independently verified).
    - **C. Production eligibility and activation:** `[ ]` Complete owner KYC/onboarding under `OQ-018` / `STEP-026`; `[ ]` Publish required production website policy pages and merchant details; `[ ]` Obtain written Cashfree confirmation of production Subscriptions API eligibility; `[ ]` Confirm mandate registration, annual UPI AutoPay eligibility, retries, and account-specific authorization requirements; `[ ]` Obtain explicit owner approval before production activation; `[ ]` Conduct controlled production smoke verification only after all gates are satisfied.
- **Objective & Scope:** Implement server-side UPI AutoPay adapter (Cashfree or Razorpay per `STEP-026`) behind `SubscriptionProviderPort` for monthly/annual INR plans, mandate creation/authorization, pre-debit notification tracking, pause/resume/cancel, and raw-body HMAC webhook signature verification (`x-webhook-signature` or `X-Razorpay-Signature`).
- **Explicit Non-Goals:** Static UPI QR or manual one-time UPI payments; PayPal Subscriptions logic.
- **Dependencies:** `026`, `029`.
- **Exact Acceptance Criteria:** Mandate authorization flow (hosted/intent/dynamic-QR only if explicitly supported by chosen PSP) works end-to-end in PSP sandbox; fail-closed config; zero secrets in logs.
- **Required Tests:** Adapter unit tests (mocked HTTP, timeouts, 4xx/5xx, signature verification) + manual PSP sandbox verification.
- **Documentation & Learning Deliverables:** Update doc 08 §14.1–§14.2, `docs/DESIGN.md`, `prompts/step-30.md`, `learning/implementation/step-30-implementation.md`, `learning/interviews/step-30-interviews.md`, and `learning/notes/step-30-notes.md`.

### STEP-031 International recurring-payment integration (ADR-029 evaluation gate)
- **Status (2026-12-29):** **Active workstream — Not Implementation-Complete (Blocked Pending Written Provider Confirmations & External Gate Closure).** On `2026-12-29`, the owner accepted **`ADR-029`** (`Accepted` for strategic direction and evaluation sequence only): **Direct PSP first, Paddle Merchant of Record fallback** (`1.` Cashfree International priority 1, not a confirmed final selection; `2.` Razorpay International in parallel; `3.` Paddle Billing MoR fallback; `4.` PayPal Subscriptions optional future only with written production approval; `5.` Lemon Squeezy disqualified). The original PayPal-first implementation path is replaced by `ADR-029`. **No international provider has yet received merchant-specific production approval, and no provider adapter implementation is authorized solely by `ADR-029`.** See [step-031-international-provider-disposition.md](../step-031-international-provider-disposition.md) for the 9 remaining gates and provider confirmation checklists.
- **Objective & Scope:** Once `OQ-018` written confirmations and `OQ-009` tax/LUT confirmation are closed for the approved provider, implement the corresponding adapter behind `SubscriptionProviderPort` (`packages/payments/src/subscriptions/provider-port.ts`) for monthly/annual international recurring billing and verified webhooks.
- **Explicit Non-Goals:** Implementing any international provider adapter before written production confirmation; treating sandbox access as production approval; touching legacy Orders v2 `createOrder`/`captureOrder`.
- **Dependencies:** `026`, `029`, `ADR-029` (`Accepted`), `OQ-018` written confirmation.
- **Exact Acceptance Criteria:** Written confirmation obtained for the 9 gates in [step-031-international-provider-disposition.md](../step-031-international-provider-disposition.md); approved provider adapter passes unit/contract tests and sandbox verification behind `SubscriptionProviderPort`.
- **Required Tests:** Adapter unit tests + approved provider sandbox verification with captured fixture payloads.
- **Documentation & Learning Deliverables:** Update doc 08 §14.3, `docs/DESIGN.md`, `prompts/step-31.md`, `learning/{implementation,interviews,notes}/step-31-paypal-subscriptions.md`.

### STEP-032 Checkout and mandate-authorisation UX
- **Status:** **Partial local implementation (`2026-12-29`); not complete; `STEP-032` learning documentation not yet created.** Currently implemented locally: `POST /api/v1/subscriptions/cashfree/return`, `apps/web/lib/payments/cashfree/return-handler.ts` (+ 5 unit tests), `apps/web/app/subscriptions/status/page.tsx`, and `buildCashfreeSubscriptionReturnUrl`. Still outstanding: server-authoritative `POST /api/v1/subscriptions`, `GET /api/v1/subscriptions/[id]`, complete plan-selection UI, Cashfree hosted checkout launch UX, confirmation polling & full checkout flow, accessibility (`axe-core`) & Playwright E2E coverage, and `STEP-032` learning deliverables (pending formal resumption of `STEP-032`).
- **Objective & Scope:** Build server-authoritative subscription checkout endpoints (`GET /api/v1/plans`, `POST /api/v1/subscriptions`, `GET /api/v1/subscriptions/[id]`) and frontend plan-selection + mandate-authorization UX (India UPI AutoPay & approved `STEP-031` international provider) with clear illustrative disclaimers and "confirming authorization" polling.
- **Explicit Non-Goals:** Granting entitlements on browser redirect; hardcoding prices in UI; deleting legacy `DossierCheckoutPanel` yet (kept until `STEP-038` cutover).
- **Dependencies:** `030`, (`031` if approved).
- **Exact Acceptance Criteria:** Browser never supplies price/plan terms; redirect params carry zero authority; WCAG 2.2 AA (`axe-core`) passes on new checkout UI.
- **Required Tests:** API contract + authz + idempotency tests; React component + `axe-core` tests; Playwright checkout flow against fake adapters.
- **Documentation & Learning Deliverables:** Update doc 07, doc 10, `docs/DESIGN.md`, `prompts/step-32.md`, `learning/{implementation,interviews,notes}/step-32-subscription-checkout-ux.md` *(not yet created; pending formal resumption of `STEP-032`)*.

### STEP-033 Webhook verification and idempotent recurring-event processing
- **Status:** **Partial local implementation and documentation (`2026-12-29`); not complete.** Currently implemented locally: `POST /api/v1/webhooks/upi-autopay`, `apps/web/lib/payments/cashfree/webhook-intake.ts` (+ 9 unit tests), signature verification & normalization, durable persistence into `webhook_events` (`persistWebhookEvent`), and local `STEP-033` learning records. Still outstanding: stream-limited request-body reading audit (beyond `request.arrayBuffer()` + post-read size check), asynchronous sweeper/worker invoking `fetchDueWebhookEventIds` and `claimWebhookEventForProcessing`, transactional business-event processing, failure/retry/terminal-state/recovery behavior, PostgreSQL integration tests covering lifecycle & concurrency, real Cashfree sandbox webhook delivery over a publicly reachable HTTPS endpoint, and international provider webhook intake only if `STEP-031` subsequently authorizes that provider.
- **Objective & Scope:** Build unified, fail-closed webhook intake endpoints (`/api/v1/webhooks/upi-autopay`, and international provider intake only if `STEP-031` authorizes it) reusing the generalized `webhook_events` persist-then-process inbox (`STEP-028` Migration `009`, preserving historical `payment_events` and `ADR-018` compatibility) with provider event uniqueness `(provider_key, provider_event_id)`, idempotent persistence (`persistWebhookEvent`), `FOR UPDATE SKIP LOCKED` claiming (`claimWebhookEventForProcessing` / `fetchDueWebhookEventIds`), transactional business-event processing, and finalize/retry for Cashfree/approved recurring subscription and payment events.
- **Explicit Non-Goals:** Accepting unverified payloads; trusting settlement status for user access.
- **Dependencies:** `028`, `030`, (`031` if approved).
- **Exact Acceptance Criteria:** Invalid signatures return `400` with no DB row; verification outage returns `503`; duplicate-after-failure processes cleanly; unmappable payment events reach `FAILED_TERMINAL` with alert, never `IGNORED`.
- **Required Tests:** Full doc 08 §10 webhook matrix adapted for recurring events (forged, duplicate-after-failure, concurrent, crash, rollback, poison event, out-of-order, real sandbox fixtures).
- **Documentation & Learning Deliverables:** Update doc 07, doc 08, `docs/DESIGN.md`, `prompts/step-033.md`, `learning/{implementation,interviews,notes}/step-033-recurring-webhooks.md`.

### STEP-034 Renewal scheduling, retries and grace periods
- **Objective & Scope:** Implement server-side renewal-state transitions (`ACTIVE → RENEWAL_DUE → PAST_DUE → RETRY_PENDING → GRACE_PERIOD → EXPIRED`), PSP state-sync polling (S3 read equivalent for subscriptions), and dunning/update-mandate UX per `STEP-027` policy.
- **Explicit Non-Goals:** Blindly charging users without PSP mandate/subscription state verification.
- **Dependencies:** `027`, `033`.
- **Exact Acceptance Criteria:** Grace-period expiry, retry exhaustion, and late-payment recovery transitions match `STEP-027` policy deterministically.
- **Required Tests:** Time-controlled state-machine & sweeper integration tests (no `Date.now()` in unit tests); dunning UI tests.
- **Documentation & Learning Deliverables:** Update doc 08, doc 15, `docs/DESIGN.md`, `prompts/step-034.md`, `learning/{implementation,interviews,notes}/step-034-renewals-retries-grace.md`.

### STEP-035 Shared entitlement & usage-metering enforcement
- **Objective & Scope:** Enforce `Free` calculation limits, `Creator` / `Publisher` subscription entitlements, and `EP-018`/`EP-019` dossier export gating (PDF/Markdown) through the single shared entitlement & metering system (`STEP-025`, `STEP-027`, `STEP-028`), ensuring product pillars contain zero provider-specific billing logic.
- **Explicit Non-Goals:** Allowing free preview (`EP-013`) to leak paid content; introducing one-time per-case or pay-per-export purchases (`ADR-028`).
- **Dependencies:** `022`, `023`, `025`, `027`, `033`, `034`.
- **Exact Acceptance Criteria:** `402/403` returned without active subscription entitlement or when `Free` calculation quota is exceeded; revoked/expired subscriptions blocked immediately on next gated action; non-owners receive `404`.
- **Required Tests:** Entitlement & quota authz matrix (`Free` within/over limit, `Creator`, `Publisher`, grace-period, expired/revoked, non-owner `404`).
- **Documentation & Learning Deliverables:** Update doc 07, doc 10, `docs/DESIGN.md`, `prompts/step-035.md`, `learning/{implementation,interviews,notes}/step-035-subscription-entitlement-gating.md`.

### STEP-036 Cancellation, upgrades, downgrades and refunds
- **Objective & Scope:** Implement self-serve subscription cancellation (`CANCELLED_AT_PERIOD_END` or immediate per `STEP-027`), plan changes (upgrade/downgrade per `STEP-027`), and verified refund/reversal handling (`SUCCESSFUL → REFUNDED | REVERSED`, revoking subscription access per policy).
- **Explicit Non-Goals:** Automated self-serve refunds if `STEP-027` forbids them; altering historical `ADR-018` order refund logic.
- **Dependencies:** `027`, `032`, `033`, `035`.
- **Exact Acceptance Criteria:** Cancelled-at-period-end users retain access until `current_period_end` then transition to `EXPIRED`; customer-initiated UPI mandate revocation in external UPI app syncs cleanly via webhook/read.
- **Required Tests:** Cancellation, external mandate revocation, plan-change, and refund/reversal revocation integration tests.
- **Documentation & Learning Deliverables:** Update doc 07, doc 08, doc 10, `docs/DESIGN.md`, `prompts/step-036.md`, `learning/{implementation,interviews,notes}/step-036-cancellations-plan-changes-refunds.md`.

### STEP-037 Settlement tracking and financial reconciliation
- **Objective & Scope:** Implement `settlement_records` ingestion and reconciliation job (gross amount/currency, provider fees/deductions, FX conversion, net settlement amount, payment/payout references, expected/actual bank dates, `reconciliation_diff_minor`), plus invariant monitoring alerts (active entitlement without valid subscription/payment; stuck renewals; terminal webhooks).
- **Explicit Non-Goals:** Coupling user access to bank settlement status; promising fixed settlement SLAs.
- **Dependencies:** `028`, `033`, `034`.
- **Exact Acceptance Criteria:** Settlement discrepancies (`RECONCILED_OR_DISCREPANT`) and `SETTLEMENT_DELAYED_OR_HELD` / `SETTLEMENT_FAILED` states surface in operator reporting without affecting active subscriber access; export/FIRA reference fields tracked for PayPal India.
- **Required Tests:** Reconciliation job tests with seeded fee/FX/payout discrepancies and invariant-violation alerts.
- **Documentation & Learning Deliverables:** Update doc 08 §15.4, doc 13, doc 15, `docs/DESIGN.md`, `prompts/step-037.md`, `learning/{implementation,interviews,notes}/step-037-settlement-reconciliation.md`.

### STEP-038 Historical order reconciliation and audit verification
- **Objective & Scope:** Reconcile any historical `orders`/`payment_events` rows from Migration `007` and verify that historical audit rows remain read-only/reconciliation-safe with zero one-time customer-payment products (`ADR-028`). Active Orders v2 application code (`DossierCheckoutPanel`, `PayPalPort`, `PayPalSandboxAdapter`, `FakePayPalAdapter`, `PgOrderRepository`, `createOrderApi`, and one-time order/price-point use-cases) was already permanently removed in `STEP-025`, with `EP-015`, `EP-016`, and `EP-017` serving as minimal `410 ERR-PAY-006` tombstones.
- **Explicit Non-Goals:** Deleting `007_payments_schema.sql` audit tables or breaking `ADR-021` financial-ledger integrity.
- **Dependencies:** `032`, `035`, `ADR-028`.
- **Exact Acceptance Criteria:** `EP-015`, `EP-016`, and `EP-017` remain retired (`410 Gone` or tombstone sunset); zero customer-facing one-time checkout or pay-per-export CTAs exist; any historical `orders`/`payment_events`/`entitlements` rows remain read-only and reconciliation-safe.
- **Required Tests:** Regression tests confirming zero new one-time orders can be created and historical audit records remain queryable.
- **Documentation & Learning Deliverables:** Update doc 07, doc 10, `docs/DESIGN.md`, `prompts/step-038.md`, `learning/{implementation,interviews,notes}/step-038-retire-onetime-checkout.md`.

### STEP-039 Sandbox, end-to-end, failure-recovery and production-readiness tests
- **Objective & Scope:** Execute comprehensive end-to-end test suite across India UPI AutoPay sandbox and International PayPal Subscriptions sandbox (or deferred gate), including webhook replay storms, crash recovery, mandate revocation, renewal retries, settlement reconciliation, and legacy one-time coexistence.
- **Explicit Non-Goals:** Deploying to production or enabling live real-money mode without owner sign-off (`STEP-043`).
- **Dependencies:** `030`–`038`.
- **Exact Acceptance Criteria:** All automated E2E, failure-recovery, DB, and boundary suites green; recorded sandbox payload fixtures committed (scrubbed of secrets/PII).
- **Required Tests:** Playwright E2E, concurrent webhook replay stress test, crash/recovery matrix, and sandbox verification log.
- **Documentation & Learning Deliverables:** Update doc 12, `docs/DESIGN.md`, `prompts/step-039.md`, `learning/{implementation,interviews,notes}/step-039-subscription-e2e-readiness.md`.

### STEP-040 Data lifecycle: two-phase deletion, purge, redaction, ledger
- **Objective:** deletion that respects the database model (doc 06 §8, ADR-021) for both historical one-time orders and active/cancelled subscriptions.
- **Scope:** `lifecycle` module; case and account deletion (phase 1 and resumable phase 2 purge, sweeper entry point); cancelling active PSP subscriptions/mandates on account deletion; refusal codes; extending/generalizing stored-file deletion before row deletion (building on STEP-023's durable, retryable dossier artifact deletion); `raw_body` redaction for final events; identity deletion via the auth adapter; tombstone vs row removal; deletion ledger writer; EP-005/EP-021 completed; `/account` UI.
- **Depends on:** 012, 023, 024, 028, 036, 011. **Decision gates:** ADR-011 (identity deletion), ADR-013 (stored files), legal retention (OQ-011) for any age-based redaction (that job stays disabled until decided).
- **Tests:** the deletion suite in doc 12 §5 (atomic phase 1, in-flight refusal, FK validity after purge, resumable purge after injected failures, tombstone integrity, no resurrection after restore plus ledger replay). **Exit:** account deletion leaves only the minimised records of doc 06 §8.4. **Docs:** 06, 07, 11, DESIGN.md.

### STEP-041 Security and privacy hardening
- **Scope:** CSP, rate limits (incl. subscription checkout & webhook endpoints), dependency/secret scanning, data export (FR-022 export half), review against doc 11 (TH-01…TH-22). **Depends on:** all prior. **Tests:** security suite. **Docs:** 11.

### STEP-042 Observability, backups, and restore drill
- **Scope:** alerts and dashboards, backup verification, **restore drill including deletion-ledger replay**. **Depends on:** 040, 041. **Exit:** documented successful restore with no deleted data resurrected. **Docs:** 13, 15.

### STEP-043 Initial CALCULATE MVP & billing release readiness gate
- **Scope:** run doc 22 §14 release criteria for the `CALCULATE` MVP and subscription billing; legal/tax items (`OQ-009`, `OQ-011`) and provider approvals resolved or explicitly accepted; sandbox E2E; go/no-go record. Mandatory before initial production release; synthetic `TEST_*` Rule Packs are never permitted in production.
- **Dependencies:** `039` (subscription E2E and payment readiness), `040` (data lifecycle and deletion), `041` (security and privacy hardening), `042` (observability, backups and restore drill), `044` (verified official production Rule Packs).
- **Exit:** owner sign-off before live billing mode. **Docs:** all.

---

## Remaining CALCULATE Enhancements (`STEP-044`–`STEP-045`)

### STEP-044 Official marketplace Rule Pack sourcing, ingestion & freshness governance
- **Step ID and title:** `STEP-044` — Universal Global Publishing Rules Engine, Platform Coverage & Freshness Governance (`ADR-030`)
- **Programme/pillar:** `CALCULATE` (`UNDERWRITE` programme)
- **Customer problem and expected outcome:** Publishers operate across diverse global retailers, POD networks, aggregators, and formats; they need a universal, auditable, dated Rule Pack v2 architecture grounded in verified first-party sources without breaking historical `v1` calculations.
- **Objective:** Implement the `ADR-030` Rule Pack v2 schema, pure BigInt/rational waterfall engine, platform/source/contractual registries, Wave 1 configuration verification, and production `TEST_*` quarantine across internal Phases A–D ([step-044-global-publishing-rules-blueprint.md](../step-044-global-publishing-rules-blueprint.md)).
- **Scope:**
  - **Phase A (Authorized `2026-12-31`):** Rule Pack v2 discriminated-union schema and bounded validator (`@nimphy/rules`), expanded publishing currencies (`0`/`2`/`3` ISO 4217 exponents) and publishing/contract primitives (`@nimphy/domain`), and pure BigInt/rational waterfall + FX + contract precedence evaluator (`@nimphy/calc-engine` `v0.3.0`), preserving `v1` (`v0.2.0`) historical behavior.
  - **Phase B:** Forward-only Migration `010` (`platform_registry`, `source_registry`, `distribution_routes`, `contractual_agreements`, `contractual_amendments`, `rule_packs` metadata, `nimphy_publish_rule_pack_v2`) and `@nimphy/persistence` repositories.
  - **Phase C:** First-party reconciliation and validation of Wave 1 candidates (Amazon KDP, IngramSpark, Draft2Digital, Apple Books, Kobo Writing Life) at configuration level (`OQ-005`).
  - **Phase D:** Production `TEST_*` quarantine, 90-day/14-day freshness governance (`OQ-006`), and coverage/provenance/estimate surfacing in `apps/web`, `@nimphy/ai`, and `@nimphy/documents`.
  - Implementation and technical verification do not require payment integration or commercial release readiness.
- **Explicit non-goals:** Scraping undocumented retailer pages, inventing missing platform/tax rules, changing `v1` historical calculation semantics, or implementing `OQ-009` tax calculations.
- **Dependencies:** `013`, `018`, `OQ-005` (Resolved), `OQ-006` (Resolved), `ADR-030` (Accepted).
- **Architecture and ADR references:** `doc 05` (`M-01`, `M-02`, `M-03`), `doc 06` (`rule_packs`), `ADR-005`, `ADR-006`, `ADR-024`, `ADR-026`, `ADR-030`, `RISK-011`.
- **Domain and data considerations:** Immutable `rule_packs` rows with `source_id`, `source_retrieved_at`, `effective_from`, `effective_to`, and RFC 8785 `content_hash`, plus immutable `CalculationExecutionManifest` snapshots.
- **Security and privacy requirements:** Least-privilege `nimphy_operator` / `nimphy_rule_publisher` execution (`ADR-026`); zero unverified rule mutation; strict `userId` scoping on contractual agreements/amendments (`P-06`); zero `eval`/expression strings.
- **AI and evidence requirements:** Rule Pack `source_ref`, `version`, `coverageStatus`, and `valueKind` (`documented` vs `estimated`) surface verbatim in `@nimphy/ai` context and `@nimphy/documents` dossiers.
- **API and frontend scope:** `EP-014` metadata display, `RulePackChip` freshness/expiry warnings, configuration-level coverage status and estimate badges.
- **Tests:** Schema validation, formula-family & boundary tests, FX/waterfall conservation property tests, contract precedence/conflict tests, resource-budget tests, `v1` differential tests, and populated-DB PG `16.16`/`18.6` migration tests (Phase B+).
- **Documentation and beginner-to-advanced learning deliverables:** Update `docs/DESIGN.md` per phase; create `prompts/step-044.md` and `learning/{implementation,interviews,notes}/step-044-*.md` upon completion.
- **Acceptance criteria:** All Wave 1 `production_supported` configurations use verified first-party sources; `TEST_*` packs blocked in production; `v1` historical replay unchanged.
- **Definition of done:** `doc 22` §§1–4, 8, 12, 14(4) satisfied (`STEP-043` and `STEP-067` remain the production release gates).
- **Status and release gate:** **In Progress — Phase A Authorized (`2026-12-31`, `ADR-030` Accepted, `OQ-005`/`OQ-006` Resolved); production release remains gated on `STEP-043` and `STEP-067`.**

### STEP-045 Production AI provider evaluation, selection & live memo activation
- **Step ID and title:** `STEP-045` — Production AI Provider Evaluation, Selection & Live Memo Activation
- **Programme/pillar:** `CALCULATE` (`UNDERWRITE` programme)
- **Customer problem and expected outcome:** Users need live, trustworthy AI-narrated business-case memos grounded strictly in deterministic calculations.
- **Objective:** Evaluate candidate production LLM providers against `MEMO_EVAL_CORPUS`, ratify `ADR-017`, and enable gated production memo generation.
- **Scope:** Vendor evaluation report (grounding pass-rate, latency, cost, zero-retention terms), production `LlmPort` adapter, per-tier AI usage metering integration (`STEP-035`), kill switch.
- **Explicit non-goals:** Allowing AI to compute or alter numbers (`P-01`), sending PII/secrets to LLM (`doc 09 §9`).
- **Dependencies:** `021`, `035`, `ADR-017`.
- **Architecture and ADR references:** `doc 09`, `doc 12 §9`, `doc 16`, `ADR-007`, `ADR-017` (`OPEN`).
- **Domain and data considerations:** Record `model_id` and `prompt_version` on `memos`; content-free `ai_invocations` telemetry.
- **Security and privacy requirements:** Legal/privacy review of provider data-retention terms (`RISK-020`); prompt-injection fail-closed validator.
- **AI and evidence requirements:** 100% number-token grounding pass-rate on `MEMO_EVAL_CORPUS` (`doc 09 §7`).
- **API and frontend scope:** Enable `EP-011` / `MemoView` in production behind feature flag and subscription/quota check.
- **Tests:** `pnpm eval:ai`, live-sandbox/provider adapter contract tests, timeout/retry/budget-exceeded tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `ADR-017`, `doc 09`, `doc 16`, `docs/DESIGN.md`, `prompts/step-045.md`, `learning/{implementation,interviews,notes}/step-045-production-ai-provider.md`.
- **Acceptance criteria:** `ADR-017` accepted; `MEMO_EVAL_CORPUS` passes 100%; production `FakeLlmAdapter` disabled.
- **Definition of done:** `doc 22` §§1–5, 8–10, 13 satisfied.
- **Status and release gate:** **Planned — Gated on `ADR-017` ratification.**

---

## DISCOVER Programme (`STEP-046`–`STEP-048`)

### STEP-046 Discovery workspace, publishing ideas & reader-problem profiles
- **Step ID and title:** `STEP-046` — Discovery Workspace, Publishing Ideas & Reader-Problem Profiles
- **Programme/pillar:** `DISCOVER`
- **Customer problem and expected outcome:** Authors and publishers lack a structured workspace to capture book ideas, reader pain points, and target audience profiles independently of financial spreadsheets.
- **Objective:** Build the independent `DISCOVER` entry point for capturing publishing ideas, reader problems, and audience profiles.
- **Scope:** `discover` domain contracts & Postgres tables, CRUD APIs, ownership isolation (`P-06`), two-phase deletion support (`ADR-021`), UI workspace (`/discover`).
- **Explicit non-goals:** Mandatory linear wizard into `CALCULATE`, automated book writing, or fabricated demand scores.
- **Dependencies:** `011`, `015`, `035`, `040`.
- **Architecture and ADR references:** `doc 03`, `doc 11`, `ADR-021`, new `DISCOVER` module ADR.
- **Domain and data considerations:** Branded `IdeaId` / `AudienceProfileId`; explicit `user_input` provenance; `pending_deletion` two-phase purge.
- **Security and privacy requirements:** Strict `user_id` scoping (`404` on non-owned), CSRF, XSS-safe plain-text rendering.
- **AI and evidence requirements:** Purely human-authored structured capture in this step; no unlabelled AI claims.
- **API and frontend scope:** `/api/v1/discover/ideas/**`, `/discover` routes (`AppShell`, WCAG 2.2 AA).
- **Tests:** Unit, DB ownership/deletion integration, API contract, and component/`axe-core` tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 02`, `doc 06`, `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-046.md`, `learning/{implementation,interviews,notes}/step-046-discover-workspace.md`.
- **Acceptance criteria:** Users can enter directly at `/discover`, manage ideas and reader-problem profiles, and delete them cleanly.
- **Definition of done:** `doc 22` §§1–10, 11b, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `DISCOVER` requirements & ADR approval.**

### STEP-047 Research management, source provenance & opportunity exploration
- **Step ID and title:** `STEP-047` — Research Management, Source Provenance & Opportunity Exploration
- **Programme/pillar:** `DISCOVER`
- **Customer problem and expected outcome:** Scattered bookmarks and notes lose source provenance, making it impossible to distinguish observed facts from assumptions later.
- **Objective:** Add structured research management, source provenance tracking, and opportunity exploration workflows to `DISCOVER`.
- **Scope:** Research notes/citations attached to discovery ideas with `provenance` (`user_input`, `official_fact`, `estimate`, `assumption`), retrieval dates, and opportunity exploration matrices.
- **Explicit non-goals:** Automated web scraping, SSRF-prone server-side URL fetching, or invented market scores.
- **Dependencies:** `046`.
- **Architecture and ADR references:** `doc 03` (`P-07`), `doc 11` (SSRF protection).
- **Domain and data considerations:** Immutable or versioned research snapshots; `sourceRef` stored as escaped plain text.
- **Security and privacy requirements:** Zero server-side fetching of untrusted URLs; strict ownership isolation.
- **AI and evidence requirements:** Explicit separation of observed citations vs assumptions (`INV-07`).
- **API and frontend scope:** Research attachment endpoints and opportunity exploration UI.
- **Tests:** Provenance validation, XSS escaping, DB integration, and E2E tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 06`, `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-047.md`, `learning/{implementation,interviews,notes}/step-047-discover-research-provenance.md`.
- **Acceptance criteria:** Every research item carries explicit provenance and retrieval metadata; zero fabricated metrics.
- **Definition of done:** `doc 22` §§1–9, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `046`.**

### STEP-048 Controlled discovery AI ideation & provenance-preserving hand-off
- **Step ID and title:** `STEP-048` — Controlled Discovery AI Ideation & Provenance-Preserving Hand-Off
- **Programme/pillar:** `DISCOVER`
- **Customer problem and expected outcome:** Users want structured AI brainstorming of reader angles and research questions without contaminating their facts or silently mutating `CALCULATE` cases.
- **Objective:** Implement controlled discovery AI ideation behind `LlmPort` and explicit, user-approved hand-off from `DISCOVER` to `VALIDATE` or `CALCULATE`.
- **Scope:** Discovery ideation prompt/validator, explicit "unvalidated AI suggestion" labelling, metered AI usage (`STEP-035`), and user-approved hand-off workflow.
- **Explicit non-goals:** Silent mutation of `CALCULATE` revisions, generating demand scores, or bypassing user review.
- **Dependencies:** `045`, `047`, `035`.
- **Architecture and ADR references:** `doc 09`, `doc 03` (`P-01`, `P-07`, `P-08`), `docs/product-strategy.md` §5.
- **Domain and data considerations:** Provenance-preserving hand-off envelope; AI suggestions tagged distinctly from `official_fact`.
- **Security and privacy requirements:** Prompt-injection isolation (`<UNTRUSTED_EVIDENCE_DATA>`), per-plan AI quota enforcement.
- **AI and evidence requirements:** Fail-closed output validation; zero fabricated market statistics.
- **API and frontend scope:** Ideation endpoint, hand-off review modal, and destination prefill.
- **Tests:** AI validator adversarial tests, hand-off non-mutation regression tests, quota enforcement tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 09`, `doc 10`, `docs/DESIGN.md`, `prompts/step-048.md`, `learning/{implementation,interviews,notes}/step-048-discover-handoff.md`.
- **Acceptance criteria:** Hand-offs require explicit user approval and preserve provenance; AI never invents market numbers.
- **Definition of done:** `doc 22` §§1–9, 12–13 satisfied.
- **Status and release gate:** **Planned — Gated on `045`, `047`.**

---

## VALIDATE Programme (`STEP-049`–`STEP-051`)

### STEP-049 Comparable-title ledger & competition analysis
- **Step ID and title:** `STEP-049` — Comparable-Title Ledger & Competition Analysis
- **Programme/pillar:** `VALIDATE`
- **Customer problem and expected outcome:** Publishers need a structured way to compare competing titles, formats, list prices, and positioning without relying on opaque third-party scores.
- **Objective:** Build the independent `VALIDATE` entry point for comparable-title research and competition analysis.
- **Scope:** Comparable-title ledger (`title`, `format`, `listPrice` in minor units, `marketplace`, `positioningNotes`, `sourceRef`, `retrievedAt`), structured comparison views, ownership & two-phase deletion.
- **Explicit non-goals:** Automated scraping of retailer sites, licensed market-data feeds without ToS approval, or manufactured demand/sales-rank scores.
- **Dependencies:** `011`, `015`, `035`, `040`.
- **Architecture and ADR references:** `doc 02 §6`, `doc 03` (`P-07`), `ADR-005`, new `VALIDATE` module ADR.
- **Domain and data considerations:** `Money` minor units for comparable prices; explicit `provenance` and `retrievedAt`.
- **Security and privacy requirements:** Strict ownership (`P-06`), zero unauthorized external scraping or SSRF.
- **AI and evidence requirements:** All comparable metrics are user-supplied or officially cited; zero synthetic BSR/sales estimates.
- **API and frontend scope:** `/api/v1/validate/**`, `/validate` UI routes.
- **Tests:** Validation, DB integration, ownership matrix, component/`axe-core` tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 02`, `doc 06`, `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-049.md`, `learning/{implementation,interviews,notes}/step-049-validate-comparables.md`.
- **Acceptance criteria:** Users can enter directly at `/validate` and build an audited comparable-title ledger with zero fabricated metrics.
- **Definition of done:** `doc 22` §§1–10, 11b, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `VALIDATE` ADR & data-sourcing policy.**

### STEP-050 Market evidence collection, evidence quality & uncertainty assessment
- **Step ID and title:** `STEP-050` — Market Evidence Collection, Evidence Quality & Uncertainty Assessment
- **Programme/pillar:** `VALIDATE`
- **Customer problem and expected outcome:** Raw competitor links don't tell a publisher how strong their evidence actually is or where critical blind spots remain.
- **Objective:** Implement structured market-evidence grading, evidence-quality diagnostics, and explicit uncertainty assessment.
- **Scope:** Evidence quality rubric (primary/verified vs anecdotal/assumption), missing-evidence diagnostics, and uncertainty summaries.
- **Explicit non-goals:** Producing opaque "viability scores" out of thin air or hiding missing evidence.
- **Dependencies:** `049`.
- **Architecture and ADR references:** `doc 03` (`P-07`), `INV-10`, `INV-11`.
- **Domain and data considerations:** Deterministic quality/completeness checks; clear provenance preservation.
- **Security and privacy requirements:** Safe handling of user-supplied evidence text and citations.
- **AI and evidence requirements:** Deterministic evidence-gap reporting; optional AI summarisation strictly bounded to cited evidence (`doc 09`).
- **API and frontend scope:** Evidence-quality endpoints and uncertainty breakdown UI.
- **Tests:** Deterministic grading unit tests, missing-evidence regression tests, UI tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-050.md`, `learning/{implementation,interviews,notes}/step-050-validate-evidence-quality.md`.
- **Acceptance criteria:** Evidence gaps and uncertainty are surfaced explicitly; zero fabricated demand scores.
- **Definition of done:** `doc 22` §§1–9, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `049`.**

### STEP-051 Validation reports & user-approved hand-off to CALCULATE / CREATE
- **Step ID and title:** `STEP-051` — Validation Reports & User-Approved Hand-Off to CALCULATE / CREATE
- **Programme/pillar:** `VALIDATE`
- **Customer problem and expected outcome:** Publishers need a shareable validation summary and a clean way to promote validated price/format assumptions into `CALCULATE` or concepts into `CREATE`.
- **Objective:** Generate deterministic validation reports and implement explicit, provenance-preserving hand-offs into `CALCULATE` and `CREATE`.
- **Scope:** Validation report assembly/export (entitlement-gated via `STEP-035`) and explicit user-approved hand-off workflow.
- **Explicit non-goals:** Silently overwriting `CALCULATE` revisions or bypassing user approval.
- **Dependencies:** `050`, `035`, `012`.
- **Architecture and ADR references:** `docs/product-strategy.md` §5, `doc 03` (`P-03`, `P-04`, `P-07`).
- **Domain and data considerations:** Immutable report snapshots; hand-off records origin validation ID and provenance.
- **Security and privacy requirements:** Entitlement-checked exports (`EP` pattern), XSS-safe Markdown/PDF escaping.
- **AI and evidence requirements:** Any AI narrative in reports must pass number/citation grounding (`doc 09`).
- **API and frontend scope:** Report generation/export APIs and hand-off confirmation UI.
- **Tests:** Report determinism, hand-off provenance preservation, entitlement gating, E2E tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-051.md`, `learning/{implementation,interviews,notes}/step-051-validate-reports-handoff.md`.
- **Acceptance criteria:** Validation reports are reproducible and entitlement-gated; hand-offs require explicit user approval.
- **Definition of done:** `doc 22` §§1–9, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `050`.**

---

## CREATE Programme (`STEP-052`–`STEP-055`)

### STEP-052 Book blueprints, structure & chapter outlines
- **Step ID and title:** `STEP-052` — Book Blueprints, Structure & Chapter Outlines
- **Programme/pillar:** `CREATE`
- **Customer problem and expected outcome:** Authors jump into drafting without a structured blueprint connecting audience promises, chapter goals, and target length.
- **Objective:** Build the independent `CREATE` entry point for book blueprints, structural architecture, and chapter outlines.
- **Scope:** Blueprint & chapter-outline data model, CRUD APIs, target word/page-count estimation, ownership & two-phase deletion, UI (`/create`).
- **Explicit non-goals:** Full-book one-click AI generation or forced entry through `DISCOVER`/`VALIDATE`.
- **Dependencies:** `011`, `015`, `035`, `040`.
- **Architecture and ADR references:** `doc 03`, `ADR-021`, new `CREATE` module ADR.
- **Domain and data considerations:** Branded `BlueprintId`, `ChapterId`; ordered chapter trees; `pending_deletion` lifecycle.
- **Security and privacy requirements:** Strict ownership isolation for unpublished manuscripts/blueprints (`P-06`).
- **AI and evidence requirements:** Purely structured human authoring in this step.
- **API and frontend scope:** `/api/v1/create/blueprints/**`, `/create` outline editor UI.
- **Tests:** Unit, DB ownership/deletion integration, API, and component/`axe-core` tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 02`, `doc 06`, `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-052.md`, `learning/{implementation,interviews,notes}/step-052-create-blueprints.md`.
- **Acceptance criteria:** Users can enter directly at `/create`, build/reorder chapter outlines, and delete projects cleanly.
- **Definition of done:** `doc 22` §§1–10, 11b, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `CREATE` ADR approval.**

### STEP-053 Research binders & source attribution system
- **Step ID and title:** `STEP-053` — Research Binders & Source Attribution System
- **Programme/pillar:** `CREATE`
- **Customer problem and expected outcome:** Authors lose track of which sources support which chapter claims, creating factual and citation risks.
- **Objective:** Build chapter-linked research binders preserving source attribution and provenance across `DISCOVER`/`VALIDATE` imports and direct uploads.
- **Scope:** Research binder entities, citation linking to chapters/sections, provenance & attribution metadata.
- **Explicit non-goals:** Auto-fabricating citations or bypassing copyright/source-rights rules.
- **Dependencies:** `052`.
- **Architecture and ADR references:** `doc 03` (`P-03`, `P-07`), `doc 11`.
- **Domain and data considerations:** Explicit citation links (`sourceRef`, `retrievedAt`, `provenance`) preserved per chapter.
- **Security and privacy requirements:** Ownership scoping, escaped plain-text rendering of untrusted citations.
- **AI and evidence requirements:** Prepares grounded source context for controlled AI writing (`STEP-055`).
- **API and frontend scope:** Research binder APIs and side-by-side outline/research UI.
- **Tests:** Citation-link integrity, DB integration, and UI tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 06`, `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-053.md`, `learning/{implementation,interviews,notes}/step-053-create-research-binders.md`.
- **Acceptance criteria:** Research items link cleanly to chapters with preserved provenance and zero silent mutation.
- **Definition of done:** `doc 22` §§1–9, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `052`.**

### STEP-054 Manuscript workflows & version history
- **Step ID and title:** `STEP-054` — Manuscript Workflows & Version History
- **Programme/pillar:** `CREATE`
- **Customer problem and expected outcome:** Authors need reliable manuscript drafting workflows with explicit version history and safe deletion.
- **Objective:** Implement section/chapter manuscript editing workflows, immutable/auditable version snapshots, and object-storage/DB lifecycle integration.
- **Scope:** Manuscript sections, explicit version snapshots (diff/restore), `DossierStoragePort`-compatible artifact storage if needed, two-phase purge (`STEP-040`).
- **Explicit non-goals:** Real-time multi-user collaborative CRDT editing (`doc 02 §6` agency/team exclusion).
- **Dependencies:** `053`, `023`, `040`.
- **Architecture and ADR references:** `doc 03` (`P-04`), `ADR-013`, `ADR-021`.
- **Domain and data considerations:** Immutable `manuscript_revisions` with `content_hash`; two-phase purge of stored manuscript blobs.
- **Security and privacy requirements:** Strict single-owner isolation (`P-06`), XSS-safe editor serialization, durable purge (`TH-22`).
- **AI and evidence requirements:** Preserves author-written vs AI-assisted attribution metadata on sections.
- **API and frontend scope:** Manuscript CRUD/snapshot endpoints and distraction-free editor UI.
- **Tests:** Revision immutability, restore/diff tests, two-phase purge integration, and E2E tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 06`, `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-054.md`, `learning/{implementation,interviews,notes}/step-054-create-manuscript-history.md`.
- **Acceptance criteria:** Manuscript versions are immutable and recoverable; deletion purges all manuscript content and blobs.
- **Definition of done:** `doc 22` §§1–10, 11b, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `053`.**

### STEP-055 Controlled AI-assisted writing & editorial quality control
- **Step ID and title:** `STEP-055` — Controlled AI-Assisted Writing & Editorial Quality Control
- **Programme/pillar:** `CREATE`
- **Customer problem and expected outcome:** Authors want AI drafting/editing assistance that respects their outline, cites their research binder, and keeps them in editorial control.
- **Objective:** Implement section-level controlled AI-assisted writing and editorial quality-control checks with mandatory human approval and source attribution.
- **Scope:** Section drafting/rewriting via `LlmPort` grounded in chapter outline + research binder, explicit accept/reject diff workflow, editorial QC checks (citation presence, consistency, readability), and metered AI usage (`STEP-035`).
- **Explicit non-goals:** Autonomous unreviewed full-book generation or inventing unverified factual citations.
- **Dependencies:** `045`, `054`, `035`.
- **Architecture and ADR references:** `doc 09`, `doc 03` (`P-01`, `P-08`), `RISK-017`, `RISK-020`.
- **Domain and data considerations:** AI drafts staged separately until author explicitly accepts into manuscript revision; source attributions preserved.
- **Security and privacy requirements:** Zero-retention provider terms (`ADR-017`), prompt-injection isolation, strict AI budget caps.
- **AI and evidence requirements:** Grounding checks verifying factual citations map to research binder entries; fail-closed on budget/validation errors.
- **API and frontend scope:** AI draft/QC endpoints, side-by-side diff approval UI, and quota feedback.
- **Tests:** Citation-grounding tests, accept/reject non-mutation tests, quota enforcement, and E2E tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 09`, `doc 10`, `docs/DESIGN.md`, `prompts/step-055.md`, `learning/{implementation,interviews,notes}/step-055-create-ai-editing-qc.md`.
- **Acceptance criteria:** AI never auto-commits prose without author approval; source attributions and AI budgets are strictly enforced.
- **Definition of done:** `doc 22` §§1–9, 12–13 satisfied.
- **Status and release gate:** **Planned — Gated on `045`, `054`.**

---

## PRODUCE Programme (`STEP-056`–`STEP-059`)

### STEP-056 Manuscript ingestion, structural validation & pre-production check
- **Step ID and title:** `STEP-056` — Manuscript Ingestion, Structural Validation & Pre-Production Check
- **Programme/pillar:** `PRODUCE`
- **Customer problem and expected outcome:** Authors entering directly with an existing manuscript need safe ingestion and structural validation before formatting for publication.
- **Objective:** Build the independent `PRODUCE` entry point for ingesting existing manuscripts (or importing from `CREATE`) and validating structure.
- **Scope:** Safe manuscript upload/import (size/type limits, sanitization), structural normalization (chapters, headings, front/back matter, images), and validation diagnostics (`/produce`).
- **Explicit non-goals:** Executing untrusted macros/scripts, HTML-to-PDF browser rendering (`ADR-012`), or pay-per-export billing.
- **Dependencies:** `011`, `023`, `035`, `040`.
- **Architecture and ADR references:** `doc 03`, `ADR-012`, `ADR-013`, new `PRODUCE` module ADR.
- **Domain and data considerations:** Immutable production source snapshots; `DossierStoragePort`-aligned private object storage.
- **Security and privacy requirements:** Strict upload MIME/size validation, zero XXE/SSRF/script execution, `P-06` ownership.
- **AI and evidence requirements:** Deterministic structural validation; no AI required.
- **API and frontend scope:** `/api/v1/produce/**`, `/produce` ingestion & structure validator UI.
- **Tests:** Malformed/adversarial file upload tests, normalization unit tests, DB/storage lifecycle tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 02`, `doc 06`, `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-056.md`, `learning/{implementation,interviews,notes}/step-056-produce-ingestion-validation.md`.
- **Acceptance criteria:** Direct entry at `/produce` works for external manuscripts; unsafe inputs fail closed.
- **Definition of done:** `doc 22` §§1–10, 11b, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `PRODUCE` ADR approval.**

### STEP-057 EPUB 3 generation & standards conformance validation
- **Step ID and title:** `STEP-057` — EPUB 3 Generation & Standards Conformance Validation
- **Programme/pillar:** `PRODUCE`
- **Customer problem and expected outcome:** Invalid EPUBs are rejected by retailers and render poorly on e-readers.
- **Objective:** Implement deterministic EPUB 3 generation and automated standards-conformance validation.
- **Scope:** Pure/adapter EPUB 3 packager (OPF, NCX/nav, XHTML, CSS, embedded fonts/images), deterministic content hashing, conformance validation suite, entitlement-gated download (`STEP-035`).
- **Explicit non-goals:** DRM wrapping or pay-per-export checkout.
- **Dependencies:** `056`, `035`.
- **Architecture and ADR references:** `doc 05` (`M-06`), `ADR-013`, `doc 15 §9` (worker trigger if heavy).
- **Domain and data considerations:** Stored `production_artifacts` with SHA-256 hash, byte length, and packager version.
- **Security and privacy requirements:** Strict XHTML/XML escaping, zero external resource fetching during packaging, private authenticated downloads.
- **AI and evidence requirements:** Deterministic packaging; exact file size in MB recorded cleanly.
- **API and frontend scope:** EPUB build & download endpoints, conformance report UI.
- **Tests:** EPUB 3 schema/conformance tests, XSS/XML-injection tests, determinism & entitlement tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 05`, `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-057.md`, `learning/{implementation,interviews,notes}/step-057-produce-epub.md`.
- **Acceptance criteria:** Generated EPUB 3 files pass standards conformance checks deterministically and enforce subscription entitlements.
- **Definition of done:** `doc 22` §§1–10, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `056`.**

### STEP-058 Print-ready interior PDF production & trim-size formatting
- **Step ID and title:** `STEP-058` — Print-Ready Interior PDF Production & Trim-Size Formatting
- **Programme/pillar:** `PRODUCE`
- **Customer problem and expected outcome:** Print-on-demand requires exact trim sizes, margins, bleed, and embedded fonts; errors cause costly print rejections.
- **Objective:** Implement deterministic print-ready interior PDF generation with configurable trim sizes, margins, running headers, and embedded fonts.
- **Scope:** Extend server-side `PdfPort` (`ADR-012`) for print book interiors (trim sizes, gutter/margins, page numbering, embedded fonts), artifact hashing/storage, and entitlement-gated download (`STEP-035`).
- **Explicit non-goals:** Browser/Chromium HTML-to-PDF rendering (`ADR-012`) or physical print fulfillment.
- **Dependencies:** `056`, `023`, `035`.
- **Architecture and ADR references:** `ADR-012` (Accepted), `ADR-013` (Accepted), `RISK-007`.
- **Domain and data considerations:** Record exact `pageCount`, trim size, renderer version, and font bundle version on `production_artifacts`.
- **Security and privacy requirements:** Zero HTML evaluation, zero network egress, locally bundled licensed fonts.
- **AI and evidence requirements:** Deterministic layout and exact page count output.
- **API and frontend scope:** Print-PDF build/download endpoints and trim/margin preview UI.
- **Tests:** Trim-size/pagination/font-embedding tests, determinism tests, Node 24/Next.js build verification.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 05`, `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-058.md`, `learning/{implementation,interviews,notes}/step-058-produce-print-pdf.md`.
- **Acceptance criteria:** Print PDFs match selected trim specs deterministically with embedded fonts and exact page count.
- **Definition of done:** `doc 22` §§1–10, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `056`.**

### STEP-059 Publication metadata, marketing assets & channel preflight checks
- **Step ID and title:** `STEP-059` — Publication Metadata, Marketing Assets & Channel Preflight Checks
- **Programme/pillar:** `PRODUCE`
- **Customer problem and expected outcome:** Publishers need validated metadata (ISBN, BISAC, descriptions, keywords) and channel preflight checks, plus a way to feed final page count / file size back into `CALCULATE`.
- **Objective:** Implement publication metadata management, asset/cover spec checks, channel-specific preflight rules, and optional user-approved hand-off of final specs to `CALCULATE`.
- **Scope:** Metadata schema & export, cover/asset dimension/DPI checks, deterministic channel preflight checklist, optional user-approved hand-off of `pageCount` / `fileSizeMb` to `CALCULATE` (creating a new `Case Revision`).
- **Explicit non-goals:** Guaranteeing retailer listing approval or directly submitting to retailer APIs without official partner access.
- **Dependencies:** `057`, `058`, `012`.
- **Architecture and ADR references:** `docs/product-strategy.md` §5, `doc 03` (`P-04`, `P-07`).
- **Domain and data considerations:** Exact `fileSizeMb` decimal string and integer `pageCount` hand-off preserving `official_fact` / `user_input` provenance.
- **Security and privacy requirements:** Safe image/asset header parsing (no ImageMagick/arbitrary binary RCE), ownership isolation.
- **AI and evidence requirements:** Optional blurb/metadata drafting strictly bounded to manuscript facts (`doc 09`); no fabricated compliance guarantees.
- **API and frontend scope:** Metadata/preflight APIs and channel preflight dashboard + `CALCULATE` sync prompt.
- **Tests:** Preflight rule unit tests, hand-off revision-immutability tests, E2E tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-059.md`, `learning/{implementation,interviews,notes}/step-059-produce-metadata-preflight.md`.
- **Acceptance criteria:** Preflight checks catch format/metadata errors deterministically; `CALCULATE` hand-off requires explicit user approval.
- **Definition of done:** `doc 22` §§1–9, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `057`, `058`.**

---

## OPTIMISE Programme (`STEP-060`–`STEP-062`)

### STEP-060 User-supplied sales & royalty records ledger (legal-gated)
- **Step ID and title:** `STEP-060` — User-Supplied Sales & Royalty Records Ledger (Legal-Gated)
- **Programme/pillar:** `OPTIMISE`
- **Customer problem and expected outcome:** Publishers want to track actual unit sales, royalties, and ad spend after launch without violating retailer Terms of Service.
- **Objective:** Build the independent `OPTIMISE` entry point for user-supplied sales and royalty records, strictly respecting legal and marketplace ToS boundaries.
- **Scope:** Manual entry and legal-cleared CSV/structured import of user-supplied sales/royalty records (`Money` minor units + ISO-4217 currency), ownership isolation (`P-06`), two-phase deletion (`STEP-040`).
- **Explicit non-goals:** Automated retailer account scraping, credential collection, or unsupported KDP report ingestion prior to legal clearance (`RISK-027`, `doc 02 §6`).
- **Dependencies:** `011`, `015`, `035`, `040`, `RISK-027` legal review.
- **Architecture and ADR references:** `doc 02 §6`, `ADR-005`, `RISK-027`, new `OPTIMISE` module ADR.
- **Domain and data considerations:** Immutable or auditable `actual_performance_records` with `observed_period`, `units`, `royalty_minor`, `currency`, `ad_spend_minor`, `provenance: 'official_fact' | 'user_input'`.
- **Security and privacy requirements:** Strict financial data isolation (`P-06`), CSV formula-injection (`=`, `+`, `-`, `@`) neutralization, retention compliance (`OQ-011`).
- **AI and evidence requirements:** Zero fabricated actuals; explicit distinction between observed actuals and projections.
- **API and frontend scope:** `/api/v1/optimise/**`, `/optimise` records UI.
- **Tests:** CSV sanitization tests, currency/money validation, DB ownership/deletion integration tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 02`, `doc 06`, `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-060.md`, `learning/{implementation,interviews,notes}/step-060-optimise-sales-ledger.md`.
- **Acceptance criteria:** Users can record and manage actual sales/royalty data cleanly with zero unlawful retailer access.
- **Definition of done:** `doc 22` §§1–10, 11b, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `RISK-027` legal clearance & `OPTIMISE` ADR.**

### STEP-061 Actual-vs-projected variance engine & forecast calibration
- **Step ID and title:** `STEP-061` — Actual-vs-Projected Variance Engine & Forecast Calibration
- **Programme/pillar:** `OPTIMISE`
- **Customer problem and expected outcome:** Publishers rarely compare post-launch actuals against their original `CALCULATE` assumptions, repeating the same estimation errors.
- **Objective:** Implement deterministic actual-versus-projected variance calculations and forecast calibration diagnostics linked to immutable `CALCULATE` runs.
- **Scope:** Pure variance calculation functions in `@nimphy/calc-engine` (or dedicated pure package depending only on `@nimphy/domain`) comparing observed actuals against `Calculation Run` Low/Base/High projections, calibration deltas, and read-only linkage.
- **Explicit non-goals:** Mutating historical `Calculation Run` snapshots (`P-04`) or promising future sales.
- **Dependencies:** `060`, `013`.
- **Architecture and ADR references:** `doc 03` (`P-01`, `P-03`, `P-04`), `ADR-005`, `ADR-023`.
- **Domain and data considerations:** Exact `Rational` / integer minor-unit variance math; single-currency matching or explicit multi-currency ADR if needed.
- **Security and privacy requirements:** Ownership check across both `actual_performance_records` and linked `calculation_runs`.
- **AI and evidence requirements:** 100% deterministic variance math; zero AI arithmetic.
- **API and frontend scope:** Variance comparison endpoints and visual actual-vs-projected charts/tables.
- **Tests:** Golden variance fixtures, 100% branch coverage on pure variance logic, boundary/zero-division tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 05`, `doc 07`, `doc 10`, `docs/DESIGN.md`, `prompts/step-061.md`, `learning/{implementation,interviews,notes}/step-061-optimise-variance-calibration.md`.
- **Acceptance criteria:** Variance math is 100% deterministic and never mutates historical `CALCULATE` runs.
- **Definition of done:** `doc 22` §§1–9, 12 satisfied.
- **Status and release gate:** **Planned — Gated on `060`.**

### STEP-062 Portfolio analytics, backlist analysis & evidence-backed recommendations
- **Step ID and title:** `STEP-062` — Portfolio Analytics, Backlist Analysis & Evidence-Backed Recommendations
- **Programme/pillar:** `OPTIMISE`
- **Customer problem and expected outcome:** Multi-title authors and small imprints need portfolio-level visibility into backlist performance and grounded, non-speculative next actions.
- **Objective:** Deliver portfolio and backlist analytics plus strictly evidence-backed improvement recommendations.
- **Scope:** Multi-title portfolio aggregation, backlist decay/payback diagnostics, optional `Publisher`/`Creator`-gated views (`STEP-035`), and evidence-cited AI recommendations (`LlmPort`).
- **Explicit non-goals:** Speculative profit guarantees (`AIR-08`), cross-tenant benchmarking without consent, or ungrounded AI advice.
- **Dependencies:** `061`, `045`, `035`.
- **Architecture and ADR references:** `doc 09`, `doc 03` (`P-01`, `P-07`), `doc 15`.
- **Domain and data considerations:** Deterministic portfolio rollups; explicit citation of observed variance metrics in recommendations.
- **Security and privacy requirements:** Strict single-user/account data isolation (`P-06`), AI budget metering.
- **AI and evidence requirements:** Every recommendation must cite specific observed variance tokens or recorded evidence; fail-closed validator.
- **API and frontend scope:** Portfolio dashboard, backlist filter views, and grounded recommendation cards.
- **Tests:** Portfolio rollup accuracy tests, AI recommendation grounding tests, entitlement/quota tests, E2E tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 07`, `doc 09`, `doc 10`, `docs/DESIGN.md`, `prompts/step-062.md`, `learning/{implementation,interviews,notes}/step-062-optimise-portfolio.md`.
- **Acceptance criteria:** Portfolio analytics match deterministic rollups; all recommendations trace to observed evidence.
- **Definition of done:** `doc 22` §§1–9, 12–13 satisfied.
- **Status and release gate:** **Planned — Gated on `061`, `045`.**

---

## Production-Readiness, Compliance & Launch Gates (`STEP-063`–`STEP-067`)

### STEP-063 Threat modelling, secrets management & subscription/payment security audit
- **Step ID and title:** `STEP-063` — Threat Modelling, Secrets Management & Subscription/Payment Security Audit
- **Programme/pillar:** Production-Readiness & Launch Gates
- **Customer problem and expected outcome:** Expanding across six pillars and recurring billing increases the attack surface; customers and the business require verified security controls before general availability.
- **Objective:** Conduct end-to-end threat modelling across all implemented pillars, harden secrets management, and audit subscription/payment security and supply-chain vulnerabilities.
- **Scope:** Full `doc 11` (`TH-01`–`TH-22`+) threat-model audit, identity/authorization penetration testing, secrets rotation & vaulting verification, webhook/mandate/entitlement security audit, and dependency/vulnerability scanning (`pnpm audit`, SBOM/CVE triage).
- **Explicit non-goals:** Deferring critical security findings to post-launch.
- **Dependencies:** `041`, `039`, and all active pillar steps being shipped.
- **Architecture and ADR references:** `doc 11`, `doc 19` (`RISK-021`–`RISK-024`), `doc 22 §5, §11`.
- **Domain and data considerations:** Verify zero PII/secrets in logs, error responses, `ai_invocations`, or `audit_log`.
- **Security and privacy requirements:** Zero unresolved Critical/High vulnerabilities; verified CSRF, Origin, SSRF, XSS, and IDOR controls.
- **AI and evidence requirements:** Adversarial prompt-injection audit across all AI-enabled pillars (`CALCULATE`, `DISCOVER`, `CREATE`, `OPTIMISE`).
- **API and frontend scope:** Security headers (CSP, HSTS), rate-limit verification across all public and authenticated routes.
- **Tests:** Automated security/authz regression suite, dependency vulnerability gate, secret-scanning gate.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 11`, `doc 19`, `docs/DESIGN.md`, `prompts/step-063.md`, `learning/{implementation,interviews,notes}/step-063-security-payment-audit.md`.
- **Acceptance criteria:** Written security sign-off with zero open Critical/High findings.
- **Definition of done:** `doc 22` §§2, 5, 11, 14(2) satisfied.
- **Status and release gate:** **Planned — Mandatory Production Gate.**

### STEP-064 Legal, regulatory, privacy & provider compliance gate
- **Step ID and title:** `STEP-064` — Legal, Regulatory, Privacy & Provider Compliance Gate
- **Programme/pillar:** Production-Readiness & Launch Gates
- **Customer problem and expected outcome:** Users and payment providers require clear legal terms, privacy disclosures, tax compliance, and lawful data handling.
- **Objective:** Complete legal, tax, privacy, and PSP compliance reviews and publish required user-facing legal policies.
- **Scope:** Terms of Service, Privacy Policy (including backup persistence per `ADR-021`), Refund & Cancellation Policy (`/legal/*`), GST/VAT & FIRA/RBI Purpose Code sign-off (`OQ-009`), data retention schedule (`OQ-011`), RBI 2026 E-Mandate compliance verification, and KDP/marketplace data legal review (`RISK-027`).
- **Explicit non-goals:** Guessing legal retention periods or making unverified compliance claims (`doc 22 §12`).
- **Dependencies:** `026`, `027`, `040`, `060` (if `OPTIMISE` ships).
- **Architecture and ADR references:** `doc 02 §8` (`OQ-009`, `OQ-011`), `doc 06 §8.4`, `doc 08 §14.1`, `doc 19` (`RISK-025`, `RISK-027`), `doc 22 §14(6)`.
- **Domain and data considerations:** Enable age-based `payment_events.raw_body` redaction and retention rules only after `OQ-011` is legally signed off.
- **Security and privacy requirements:** Verify account export (`FR-022`) and two-phase deletion disclosures match actual system behaviour.
- **AI and evidence requirements:** Verify AI provider data-retention terms match Privacy Policy disclosures (`RISK-020`).
- **API and frontend scope:** `/legal/terms`, `/legal/privacy`, `/legal/refunds` pages linked from footer and subscription checkout.
- **Tests:** `pnpm docs:check`, legal-page accessibility (`axe-core`) and link checks.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 02`, `doc 06`, `doc 10`, `doc 11`, `docs/DESIGN.md`, `prompts/step-064.md`, `learning/{implementation,interviews,notes}/step-064-legal-compliance-gate.md`.
- **Acceptance criteria:** `OQ-009`, `OQ-011`, and `RISK-025` resolved or formally accepted in writing by owner; PSP-required policy pages live.
- **Definition of done:** `doc 22` §§8, 11b, 14(6)–(7) satisfied.
- **Status and release gate:** **Planned — Mandatory Production Gate.**

### STEP-065 CI/CD environment separation, performance, scalability & disaster recovery
- **Step ID and title:** `STEP-065` — CI/CD Environment Separation, Performance, Scalability & Disaster Recovery
- **Programme/pillar:** Production-Readiness & Launch Gates
- **Customer problem and expected outcome:** Production traffic and background jobs must remain fast, isolated from staging/dev, and recoverable from catastrophic failures without resurrecting deleted user data.
- **Objective:** Verify strict environment separation, performance/scalability targets (`doc 15`), and full backup/disaster-recovery drills.
- **Scope:** Dev/staging/prod CI/CD isolation (`doc 13`), separate AWS/DB/PSP/Clerk credentials per environment, load/performance testing (`NFR-002`, `NFR-003`, `NFR-005`), scaling-trigger verification (`doc 15 §9`), and automated backup + disaster recovery drill including `ADR-021` deletion-ledger replay.
- **Explicit non-goals:** Introducing premature microservices (`P-02`, `ADR-001`) without hitting documented `doc 15` triggers.
- **Dependencies:** `042`, `063`.
- **Architecture and ADR references:** `doc 13`, `doc 15`, `ADR-001`, `ADR-009`, `ADR-010`, `ADR-021`.
- **Domain and data considerations:** Verify forward-only migrations (`ADR-015`) and deletion-ledger replay integrity on restored snapshots.
- **Security and privacy requirements:** Zero production secrets in staging/dev or CI PR contexts; separate production AWS account (`ADR-013`).
- **AI and evidence requirements:** Verify AI timeout/degradation ladder (`doc 15 §8`) under load without blocking core calculations.
- **API and frontend scope:** Measure p95 latency across calculation, dossier, and subscription checkout routes.
- **Tests:** Load/latency benchmarks, chaos/failover test, documented DR restore drill with zero deleted-data resurrection.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 13`, `doc 15`, `docs/DESIGN.md`, `prompts/step-065.md`, `learning/{implementation,interviews,notes}/step-065-cicd-performance-dr.md`.
- **Acceptance criteria:** All NFR latency/reliability targets measured and met; DR restore drill passed and recorded.
- **Definition of done:** `doc 22` §§10, 14(1), 14(3) satisfied.
- **Status and release gate:** **Planned — Mandatory Production Gate.**

### STEP-066 Operational runbooks, incident response, support & billing operations
- **Step ID and title:** `STEP-066` — Operational Runbooks, Incident Response, Support & Billing Operations
- **Programme/pillar:** Production-Readiness & Launch Gates
- **Customer problem and expected outcome:** When webhooks fail, mandates are revoked, or users need billing support, operators need clear, audited procedures to resolve issues safely.
- **Objective:** Establish production operational runbooks, incident-response procedures, observability/alerting verification, and customer-support/billing-ops workflows.
- **Scope:** Runbooks for `FAILED_TERMINAL` webhooks (`doc 08 §5.10`), stuck renewals/settlement discrepancies, AI/PSP outages (`doc 15 §8`), deletion purge failures, operator requeue/dismiss tooling (`FR-023`), incident-response escalation, and support/refund handling workflows.
- **Explicit non-goals:** Exposing operator endpoints to public traffic (`doc 07 §2`) or granting manual DB superuser access for routine support.
- **Dependencies:** `037`, `042`, `065`.
- **Architecture and ADR references:** `doc 07` (`FR-023`), `doc 08 §5.10–5.11`, `doc 13`, `doc 15`, `doc 19` (`RISK-029`, `RISK-031`).
- **Domain and data considerations:** Every operator action writes an allow-listed `audit_log` entry with `actor_kind = 'operator'`.
- **Security and privacy requirements:** Operator authentication & least-privilege access; zero PII/prompt leakage in dashboards or alerts.
- **AI and evidence requirements:** AI kill-switch drill verified without impacting deterministic `CALCULATE` availability.
- **API and frontend scope:** Internal/restricted operator diagnostics & reconciliation views; support-ready error/correlation IDs in UI.
- **Tests:** Tabletop incident-response drill, kill-switch activation tests, operator requeue/dismiss audit tests.
- **Documentation and beginner-to-advanced learning deliverables:** Update `doc 13`, `doc 15`, `docs/DESIGN.md`, `prompts/step-066.md`, `learning/{implementation,interviews,notes}/step-066-runbooks-support-ops.md`.
- **Acceptance criteria:** All critical failure modes have tested alerts, kill switches, and written runbooks.
- **Definition of done:** `doc 22` §§7, 9, 14(8) satisfied.
- **Status and release gate:** **Planned — Mandatory Production Gate.**

### STEP-067 Production smoke testing, rollback verification & final production release gate
- **Step ID and title:** `STEP-067` — Production Smoke Testing, Rollback Verification & Final Production Release Gate
- **Programme/pillar:** Production-Readiness & Launch Gates
- **Customer problem and expected outcome:** Before inviting paying customers, the team must prove that production deployments, live billing webhooks, and rollback procedures work safely end-to-end.
- **Objective:** Execute production smoke tests, verify rollback readiness, and complete the final owner go/no-go release gate before enabling live billing and public access.
- **Scope:** Controlled production deployment, non-destructive smoke tests (auth, `Free` `CALCULATE` flow, live-mode PSP config/webhook verification, health/alerting), verified rollback procedure (`doc 13`), cost-cap verification (`doc 16`), and formal owner sign-off (`doc 22 §14`).
- **Explicit non-goals:** Declaring production readiness on paper without executed smoke tests, rollback drills, and owner sign-off.
- **Dependencies:** `063`, `064`, `065`, `066`.
- **Architecture and ADR references:** `doc 13`, `doc 16`, `doc 22 §14`.
- **Domain and data considerations:** Confirm zero `TEST_*` Rule Packs and zero `FakeLlmAdapter` / `FakePayPalAdapter` active in production.
- **Security and privacy requirements:** Confirm production secrets, HTTPS/TLS, webhook signatures, and fail-closed guards active.
- **AI and evidence requirements:** Confirm AI cost caps and kill switches active (`doc 16`).
- **API and frontend scope:** Full production smoke verification across public, authenticated, and subscription-gated routes.
- **Tests:** Production smoke suite, rollback drill record, final `pnpm typecheck && pnpm lint && pnpm arch:check && pnpm test && pnpm build` check.
- **Documentation and beginner-to-advanced learning deliverables:** Update `docs/DESIGN.md` with go/no-go release record, `prompts/step-067.md`, `learning/{implementation,interviews,notes}/step-067-production-release-gate.md`.
- **Acceptance criteria:** All `doc 22 §14` criteria satisfied; rollback verified; owner go/no-go sign-off recorded.
- **Definition of done:** `doc 22` §§1–14 completely satisfied.
- **Status and release gate:** **Planned — Final Go-Live Gate.**

## Decision gates (OPEN items that must be resolved before a step starts)

| Decision | Needed before |
|---|---|
| Owner approval of this package | STEP-001 |
| OQ-013 licence; OQ-014 carry-over candidates; ADR-010 hosting | STEP-001 (licence, CI vendor), preview deployments |
| ADR-015 migration tool | STEP-010 |
| ADR-011 identity provider | STEP-011 |
| ADR-017 AI provider and model (OPEN — production selection explicitly deferred 2026-12-10; `FakeLlmAdapter` dev/test only; production AI generation disabled) | Before enabling production AI generation |
| ADR-012 PDF renderer, ADR-013 dossier storage (**Accepted 2026-12-12**) | STEP-023 |
| ADR-018 / OQ-007 entitlement scope and refund policy (historical one-time `dossier_export` **Accepted 2026-12-13**; superseded for new commercial offerings by `ADR-027`, 2026-12-15) | STEP-024 (historical schema) |
| ADR-027 / ADR-028 / ADR-029 (`Accepted` 2026-12-29) / OQ-018 Provider onboarding & eligibility (India UPI AutoPay PSP + International evaluation: Cashfree #1, Razorpay parallel, Paddle MoR fallback, PayPal optional) | STEP-026, STEP-031 |
| OQ-015–OQ-017 Final subscription product, Free quota, Creator/Publisher boundaries, trial, cancellation & entitlement policy | STEP-027 |
| OQ-004 free vs paid boundary (**Closed 2026-12-10**) | STEP-022 |
| OQ-005 marketplaces/formats; OQ-006 rule sourcing | STEP-004 (schema), STEP-044 (official production Rule Packs) |
| OQ-008 concierge gate | before STEP-025 (recommended) |
| OQ-011 legal retention; OQ-009 tax; legal review; RISK-027 KDP legal review | STEP-040 (age-based redaction stays off), STEP-043, STEP-060, STEP-064 |

## Deletion implementation staging

Case deletion (FR-001, P0) is first built in STEP-012 with the two-phase shape and `pending_deletion` status over the tables that exist then; STEP-023 adds durable, retryable deletion handling for its canonical dossier and PDF artifacts when a case is purged (preserving database/object-storage consistency and crash recoverability); STEP-024 adds the payment-aware guards; STEP-040 extends and generalizes stored-file deletion for later capabilities and completes account deletion, redaction, tombstoning and the ledger. No step may introduce a hard `DELETE` of a case outside the purge path.

## Dependency graph (summary)

```mermaid
flowchart LR
  S1[001-003 Foundations] --> S2[004-009 Engine + rules]
  S1 --> S3[010-014 DB, auth, cases API, audit]
  S2 --> S4[013 Calculation API]
  S3 --> S4
  S4 --> S5[015-018 UI]
  S4 --> S6[019-021 AI memo]
  S6 --> S7[022-023 Dossier]
  S3 --> P24[024 Payments schema legacy]
  P24 --> P25[025 Subscription-first foundation]
  S7 --> P25
  P25 --> S26[026 Provider onboarding + eligibility]
  S26 --> S27[027 Subscription product policy]
  P24 --> S28[028 Subscription domain + schema]
  S27 --> S28
  P25 --> S29[029 Provider contracts + fakes]
  S28 --> S29
  S26 --> S30[030 India UPI AutoPay]
  S29 --> S30
  S26 --> S31[031 PayPal Subscriptions conditional]
  S29 --> S31
  S30 --> S32[032 Subscription checkout UX]
  S31 --> S32
  S30 --> S33[033 Recurring webhooks]
  S31 --> S33
  S33 --> S34[034 Renewals, retries, grace]
  S7 --> S35[035 Shared entitlement + metering]
  S34 --> S35
  S35 --> S36[036 Cancel, plan changes, refunds]
  S33 --> S37[037 Settlement + reconciliation]
  S35 --> S38[038 Retire legacy Orders v2]
  S36 --> S39[039 Subscription E2E + readiness]
  S37 --> S39
  S38 --> S39
  S36 --> L40[040 Data lifecycle]
  S7 --> L40
  P24 --> L40
  S39 --> H41[041-042 Hardening, backups, restore]
  L40 --> H41
  S5 --> C44[044 Official Rule Packs]
  S39 --> R43[043 Initial release gate]
  L40 --> R43
  H41 --> R43
  C44 --> R43
  S6 --> C45[045 Prod AI - ADR-017]
  S35 --> C45
  R43 --> D46[046-048 DISCOVER]
  C45 --> D46
  R43 --> V49[049-051 VALIDATE]
  R43 --> CR52[052-055 CREATE]
  C45 --> CR52
  R43 --> PR56[056-059 PRODUCE]
  R43 --> OP60[060-062 OPTIMISE]
  C44 --> OP60
  R43 --> G63[063-067 Production-readiness & go-live]
  C44 --> G63
  C45 --> G63
  D46 --> G63
  V49 --> G63
  CR52 --> G63
  PR56 --> G63
  OP60 --> G63
```
