# 18 — Architecture Decision Records

Status vocabulary: **Accepted** (owner approved), **Proposed** (recommended, awaiting approval), **Superseded** (replaced by a later ADR), **OPEN** (no recommendation yet; `Status: OPEN — requires explicit decision.`). The architecture package remains a living proposal unless separately approved. Individual ADR decisions can be Accepted independently. **ADR-005 is Accepted** (repository owner approved 2026-11-12). Other ADR statuses remain unchanged unless separately authorized. Detailed separate ADR files under `docs/adr/` are ADR-016.

**Template.** Every ADR carries: Context · Problem · Options considered · Decision · Rationale · Consequences · Security and operational implications · Status · Revisit when. ADR-019 to ADR-022 (added in 0.3.0) use the full template; earlier ADRs keep their compact form and gain the missing fields when they are next amended.

## Index

| ADR | Title | Status |
|---|---|---|
| 001 | Modular monolith | Proposed |
| 002 | TypeScript, pnpm workspace, Next.js/React, Tailwind | Proposed |
| 003 | PostgreSQL as system of record | Proposed |
| 004 | Pure, I/O-free calculation engine | Proposed |
| 005 | Money as integer minor units; rounding in Rule Packs | Accepted |
| 006 | Immutable, versioned Rule Packs | Proposed |
| 007 | Provider-agnostic AI port; numbers by token, validated | Proposed |
| 008 | Payment proof via verified webhooks + reconciliation | **Superseded** by 019 and 020 |
| 009 | No queue at MVP; DB-backed jobs on trigger | Proposed |
| 010 | Hosting platform | OPEN (leaning A: serverless + managed Postgres) |
| 011 | Authentication provider | Accepted |
| 012 | PDF rendering approach | Accepted |
| 013 | Dossier object storage and historical artifact integrity | Accepted |
| 014 | Postgres row-level security | OPEN |
| 015 | Migration tool | Accepted |
| 016 | ADR file layout; reconciliation with any pre-existing repository decisions | OPEN |
| 017 | AI provider and model | OPEN |
| 018 | Entitlement scope and refund policy | Accepted |
| 019 | Webhook inbox: persist verified events, process in a separate atomic transaction, explicit status/lease/retry/terminal states | Proposed |
| 020 | Canonical PayPal capture: one authenticated owner-only endpoint (EP-023), one `settleCapture`, three server-side evidence sources | Proposed |
| 021 | Data lifecycle: two-phase deletion, tombstoned user, purge, minimised retained payment records | Proposed |
| 022 | Evidence governance: source-conflict rules and validation-gated scope | Proposed |
| 023 | Calculation reproducibility, canonical results hash, and trace separation | Accepted |
| 024 | Revision-level Rule Pack pinning and natural request idempotency | Accepted |
| 025 | Sensitivity request configuration and strict perturbation semantics | Accepted |
| 026 | Least-privilege Rule Pack publishing via dedicated function-owner role | Accepted |
| 027 | Subscription-only commercial model, multi-provider recurring billing, and STEP-025 transition | Proposed |
| 028 | Subscription-only commercial model (Free, Creator, Publisher) and prohibition of one-time purchases | Accepted |
| 029 | International recurring-payment provider disposition and conditional replacement of PayPal Subscriptions | Accepted |
| 030 | Universal Global Publishing Economics Rules Engine (Rule Pack v2 & Pure BigInt/Rational Waterfall) | Accepted |

Template for each: Context · Problem · Alternatives · Decision · Rationale · Consequences · Status · Revisit when.

---

## ADR-001 Modular monolith — Proposed
- **Context:** early-stage, unvalidated product, small team, brief says prefer a modular monolith.
- **Problem:** how to structure deployables.
- **Alternatives:** (a) microservices; (b) separate frontend SPA + API service; (c) modular monolith.
- **Decision:** (c) one deployable with enforced module boundaries (doc 03).
- **Rationale:** lowest operational cost and complexity; boundaries preserve extraction options.
- **Consequences:** shared failure domain; PDF/AI work shares runtime limits.
- **Revisit when:** a scaling trigger in doc 15 §9 fires or team size forces independent deploys.

## ADR-002 TypeScript stack — Proposed
- **Context:** no repository stack found. (Author-side note: the requester's profile suggests familiarity with this stack; that is a convenience factor, not evidence of an established decision.)
- **Problem:** choose language/framework.
- **Alternatives:** (a) TypeScript + Next.js + pnpm workspace; (b) Python backend + React SPA; (c) Rails/Django-style full-stack.
- **Decision:** (a).
- **Rationale:** one language for UI, API, shared validation schemas and the engine; strong typing for money logic; broad hosting support; easy testing of pure packages.
- **Consequences:** JS number pitfalls ⇒ money must use integers (ADR-005); framework upgrade churn.
- **Revisit when:** repository evidence shows a different established stack, or PDF/AI needs favour another runtime.

## ADR-003 PostgreSQL — Proposed
- **Alternatives:** SQLite/libSQL, document DB, Postgres.
- **Decision:** Postgres. **Rationale:** transactions, unique constraints for idempotency, jsonb snapshots, trigger-enforced immutability, portable. **Consequences:** managed hosting cost/limits to verify. **Revisit:** free-tier or cost blockers.

## ADR-004 Pure calculation engine — Proposed
- **Decision:** `calc-engine` is a dependency-free pure package; all I/O outside; engine version recorded per run. **Rationale:** INV-01/02/06, testability. **Consequences:** adapters must supply fully-resolved inputs. **Revisit:** never for purity; only for performance if proven.

## ADR-005 Money representation and rounding — Accepted
- **Context:** Financial calculations require exact determinism (P-01), zero floating-point representation, and verifiable precision across varying marketplace royalty policies and production costs.
- **Problem:** How to represent monetary amounts, model fractional intermediary calculations (rates, pages, delivery sizes), and execute rounding consistently across per-unit and aggregate scenario boundaries.
- **Alternatives considered:** (a) IEEE-754 floating-point numbers (rejected: non-deterministic rounding and catastrophic cancellation); (b) Generic decimal library across all domain packages (rejected: adds external dependency surface and runtime overhead); (c) Integer minor units paired with ISO currency codes, backed by exact arbitrary-precision rational arithmetic (`Rational` BigInt) within the calculation engine (chosen).
- **Decision:**
  - **A. Money representation:** Money is represented as an integer number of minor units (e.g. cents, pence) paired with an ISO-4217 currency code in storage, domain interfaces, and public APIs. Floating-point calculations for financial amounts are strictly prohibited. Where fractional intermediate values occur, they must be computed using exact rational arithmetic (`Rational` with canonical numerator/denominator BigInts) inside `packages/calc-engine`.
  - **B. Approved rounding modes (Rule Pack declared):**
    1. `round_half_up`: Nearest integer minor unit; exact ties round away from zero (+2.5 -> +3, -2.5 -> -3).
    2. `round_half_even`: Nearest integer minor unit; exact ties round to the nearest even integer (Banker's rounding: +2.5 -> +2, +3.5 -> +4, -2.5 -> -2, -3.5 -> -4).
    3. `round_down`: Truncation toward zero (+2.7 -> +2, -2.7 -> -2).
    4. `round_up`: Rounding away from zero (+2.1 -> +3, -2.1 -> -3).
    Default mode when a Rule Pack is silent: not allowed — each pack must explicitly declare its rounding policy.
  - **C. Rounding points and sequence:**
    - `per_unit`:
      1. Calculate exact gross royalty as Rational.
      2. Round gross royalty to an integer minor unit using the Rule Pack's declared rounding mode.
      3. Calculate exact production/distribution cost as Rational.
      4. Round any fractional monetary cost using the same Rule Pack rounding mode (already-integer costs remain unchanged).
      5. Subtract rounded cost from rounded royalty to yield net contribution: `grossRoyaltyMoney - productionCostMoney = netContributionMoney`.
      6. Return Money values in integer minor units.
    - `per_total`:
      1. Calculate exact per-unit gross royalty as Rational.
      2. Calculate exact per-unit production/distribution cost as Rational.
      3. Preserve both exact Rational amounts without premature rounding.
      4. Per-unit Money fields governed by deferred rounding remain null.
      5. STEP-006 aggregates both exact components by quantity Q (`exactTotalRoyalty = exactPerUnitRoyalty * Q`, `exactTotalCost = exactPerUnitCost * Q`).
      6. STEP-006 rounds aggregate royalty and aggregate cost separately, exactly once, using the Rule Pack's declared rounding mode.
      7. Aggregate contribution is derived by subtraction: `totalContribution = roundedTotalRoyalty - roundedTotalCost`.
  - **D. Proportional ebook delivery cost:** Digital delivery fees are calculated strictly proportionally to the exact supplied file size in MB: `deliveryCostMinorExact = costPerMbMinor * exactFileSizeMb`. The file size input is an exact decimal string (e.g. `"0.1"`, `"0.5"`, `"1"`, `"2.1"`, `"10.25"`) parsed into exact Rational. No ceiling-to-whole-megabyte policy is applied.
  - **E. Cost rounding:** When an exact production or distribution cost contains fractional minor units, apply the Rule Pack's declared rounding mode at its designated rounding point (once per unit under `per_unit`; once after quantity aggregation under `per_total`).
  - **F. Contribution derivation:** Contribution is always derived by subtraction after the applicable components have been rounded at their declared boundary. Ebook and physical book costs and contributions must always preserve the currency of the Rule Pack.
- **Rationale:** Guarantees 100% bit-for-bit reproducible financial calculations; prevents fractional minor-unit drift across unit and aggregate scenarios; respects exact marketplace commercial rules.
- **Consequences:** Formats and currency symbols are handled at the display edge only; multi-currency conversion is excluded from MVP; callers must supply valid Rule Packs with declared rounding policies.
- **Status:** Accepted — repository owner approved 2026-11-12.
- **Revisit when:** Currencies with non-2 minor-unit exponents or cross-currency exchange rate conversions are introduced.

## ADR-006 Rule Packs — Proposed
- **Context:** Declarative royalty, printing, and digital distribution economics require exact, versioned, and immutable publishing rules to satisfy determinism (P-01), traceability (P-03), and immutability (P-04).
- **Problem:** How to define, validate, hash, and select publishing rules so financial calculations are permanently reproducible while preventing unverified or fabricated commercial facts from entering production (OQ-006).
- **Alternatives considered:** (a) Embed rules directly in application code (rejected: requires redeployment for rule changes and lacks database-level immutability/auditability); (b) Dynamic script-based calculation rules (rejected: violates deterministic purity and opens security risks); (c) Declarative JSON Rule Packs with cryptographic content hashing and SemVer date selection (chosen).
- **Decision:** Freeze v1 Rule Pack schema (`RulePack` entity with nominal UUID `id`, `pack_key`, SemVer `version`, `status` in `['draft', 'published', 'retired']`, `marketplace`, `format`, `currency`, `effective_from`, `effective_to` with `check (effective_to is null or effective_to > effective_from)`, `source_ref`, `source_retrieved_at`, declarative `content`, and SHA-256 `content_hash`). Selection resolves via `selectRulePack(marketplace, format, asOf)` matching inclusive date boundaries with SemVer descending precedence. Synthetic packs are strictly quarantined with `TEST_*` prefix and prohibited from production publication.
- **Consequences:** Rule updates require publishing new SemVer rows; old runs remain bit-for-bit reproducible by Rule Pack ID and content hash; calculations depend on pure data without dynamic code execution.
- **Status:** Proposed (v1 schema frozen and verified in STEP-004).
- **Revisit when:** Rule calculation requirements exceed declarative tier and formula parameters.

## ADR-007 AI port and number-token grounding — Proposed
- **Decision:** `LlmPort` abstraction; context carries number tokens; validator enforces grounding; render substitutes canonical values; fail closed. **Alternatives:** let model write numbers and diff afterwards (rejected: weaker guarantee). **Consequences:** slightly constrained prose; more validator work. **Revisit:** when evaluation shows excessive rejection.

## ADR-008 Payment verification — **Superseded** (by ADR-019 and ADR-020, 2026-11-04)
- **Original decision (0.1.0):** entitlement granted only inside the webhook (or reconciliation) transaction after signature verification, with idempotency by event id; client redirect informational.
- **Why superseded:** (1) "idempotency by event id" was implemented as "a duplicate id means already processed", which loses a payment when the first processing attempt failed after the event row was stored (ADR-019 fixes this); (2) the capture trigger was left undefined, and refusing our own authenticated capture response as evidence made the UX wait for webhooks needlessly while leaving no controlled capture path (ADR-020 fixes this). The security intent is unchanged: nothing browser-supplied is ever evidence of payment (INV-13).

## ADR-009 Background processing — Proposed
- **Decision:** no queue/worker at MVP; scheduled endpoints only; adopt `jobs` table with `SKIP LOCKED` when memo/PDF exceeds limits. **Alternatives:** managed queue now (rejected: cost/complexity). **Revisit:** doc 15 triggers.

## ADR-010 Hosting — OPEN
Status: OPEN — requires explicit decision. Leaning Option A in doc 13 §3; decision needs verified free-tier limits, function time limits for PDF/AI, and commercial-use terms. **Carry-over candidate:** the owner-stated predecessor plan named AWS (doc 01 R-3); compatible with either option; resolved by owner confirmation (OQ-014).

## ADR-011 Authentication — Accepted

- **Context:** Nimphy requires an identity provider for user authentication, session management, and local `app_users` linkage (STEP-011) while preserving anonymous access to non-persistent calculations (OQ-010).
- **Decision:** Adopt **Clerk** (`@clerk/nextjs`) as Nimphy's managed authentication and session provider, provisioned as a **separate Clerk application** isolated from Fluxora (separate credentials, sessions, cookies, callbacks, and environment configuration).
- **Session & Cost Policy:** Start on Clerk's Hobby tier without paid-plan dependencies. Accept Clerk's default fixed seven-day session lifetime initially without building custom session infrastructure or storing provider session tokens in Nimphy's database.
- **Identity Mapping & Boundaries:** Clerk owns authentication session creation, rotation, and cookies. Nimphy resolves the authenticated Clerk subject (`auth()`) to a local `app_users` row via `idp_subject` (never merging accounts by email alone, never resurrecting tombstoned rows), enforces `app_users.status = 'active'` on every protected request, and uses signed double-submit CSRF tokens + `Origin` checks for mutations.
- **Status:** Accepted — owner approved 2026-11-26 for STEP-011.
- **Revisit when:** Custom idle/absolute session lifetimes, SAML/SSO, or multi-tenant organizations become required (which would require a paid Clerk tier or re-evaluation).

## ADR-012 PDF rendering — Accepted

- **Context:** STEP-023 requires rendering immutable PDF dossiers from validated `DossierDocument` structures while preserving `@nimphy/documents` purity (`@nimphy/domain` only) and avoiding SSRF, HTML-injection, and browser-runtime hazards.
- **Problem:** Select a PDF rendering approach, package boundary, font strategy, and determinism/security model compatible with Node.js 24 (`24.18.0`) and Next.js (`16.4.5`) production builds.
- **Alternatives considered:**
  - **Option A — HTML→PDF via headless browser (Chromium/Puppeteer/Playwright):** High CSS layout fidelity, but heavy runtime footprint, serverless bundle/timeout constraints, and a large HTML-injection/SSRF attack surface. Rejected.
  - **Option B — Markdown→HTML→PDF toolchain:** Inherits HTML interpretation risks and external resource hazards. Rejected.
  - **Option C — React-based PDF renderer or custom low-level PDF writer:** Introduces React coupling or manual font/Unicode layout complexity. Rejected.
  - **Option D (Chosen) — PDFKit behind a provider-independent `PdfPort` in a server-side adapter:** Programmatic PDF generation with zero HTML interpretation, locally bundled licensed fonts, Unicode support, and deterministic metadata/timestamps.
- **Decision:**
  - Adopt **PDFKit** behind a provider-independent `PdfPort` interface.
  - PDFKit must remain strictly inside the server-side infrastructure adapter; it must never be imported by `@nimphy/documents` or client bundles.
  - `@nimphy/documents` remains pure and depends **only** on `@nimphy/domain`, defining the `PdfPort` contract, canonical `DossierDocument` serialization, and validated rendering inputs.
  - Bundle **licensed fonts locally** (no system-font assumptions, no remote font fetching) with Unicode support.
  - Enforce **deterministic metadata** (recording `dossierSchemaVersion`, renderer version, and font bundle version) and **controlled timestamps** derived from immutable snapshot metadata rather than wall-clock `Date.now()`.
  - Prohibit HTML interpretation, remote resources, browser rendering, and outbound network access during PDF rendering.
  - STEP-023 implementation must verify Node.js 24 and Next.js production build compatibility (including server-side bundling of PDFKit font/metric assets).
- **Rationale:** Programmatic PDFKit rendering eliminates HTML/CSS injection and browser SSRF surfaces by construction (`TH-10`, `TH-13`, `TH-18`), keeps `@nimphy/documents` pure and unit-testable (P-01, P-09), preserves adapter reversibility behind `PdfPort` (P-10), and fits serverless/container memory and startup limits.
- **Consequences:** Layout is programmatic rather than HTML/CSS; licensed font files must be bundled in the server-side adapter; Next.js production build compatibility must be verified in STEP-023; full paid PDF downloads and `EP-019` remain deferred to STEP-028.
- **Security and operational implications:** Untrusted user text and `sourceRef` values are rendered as escaped plain text with zero network egress; PDF metadata records only deterministic renderer/font versions and controlled timestamps without host paths or secrets.
- **Status:** Accepted — product owner approved 2026-12-12 (STEP-023 ratification).
- **Revisit when:** Editorial layout requirements exceed programmatic PDFKit capabilities, or Node.js/Next.js runtime constraints require swapping the adapter behind `PdfPort`.

## ADR-013 Dossier object storage and historical artifact integrity — Accepted

- **Context:** STEP-022B introduced `public.dossiers` with a single nullable `storage_key` column for `markdown` free previews. STEP-023 requires persisting both the canonical validated `DossierDocument` serialization and the rendered PDF bytes as immutable historical artifacts.
- **Problem:** Decide whether to store generated artifacts vs regenerate on demand, choose local development and future production storage backends, define AWS account isolation, and prevent overloading `dossiers.storage_key`.
- **Alternatives considered:**
  - **Option A — Regenerate on demand with no object storage:** Avoids storage cost and purge coordination, but recomputes PDF bytes on every download and cannot verify historical PDF byte hashes without re-running historical renderer/font bundles. Rejected.
  - **Option B — Overload `dossiers.storage_key` for a single file:** Cannot represent both the canonical `DossierDocument` serialization and the rendered PDF bytes with independent keys, hashes, sizes, and content types. Rejected.
  - **Option C (Chosen) — Provider-independent `DossierStoragePort` with S3-compatible object storage (RustFS optional local dev; AWS S3 future production) and a normalized `dossier_artifacts` table in PostgreSQL.**
- **Decision:**
  - Adopt a provider-independent `DossierStoragePort` for storing and retrieving immutable dossier binary artifacts.
  - Use the **official AWS SDK for JavaScript v3** in the server-side storage adapter with **configurable endpoints** so the same S3-compatible client works across local development and future production.
  - Use **RustFS** as optional local Docker development storage. No AWS resources, buckets, credentials, or cloud provisioning are permitted during local STEP-023 development.
  - **AWS S3** is the intended future production backend, provisioned in a **separate AWS account for Nimphy** (Fluxora's AWS credits are **not** allocated to Nimphy).
  - **Historical Artifact Integrity (Two-Artifact Model):** STEP-023 must store two distinct immutable artifacts per dossier snapshot:
    1. Canonical validated `DossierDocument` serialization.
    2. Rendered PDF bytes.
    Each artifact requires its own object key, SHA-256 byte hash, byte length, and content type in a dedicated `dossier_artifacts` table linked to the immutable `dossiers` row (with appropriate foreign keys and uniqueness constraints) rather than overloading `dossiers.storage_key`. PDF metadata must record renderer and font bundle versions.
  - **Authority split:** PostgreSQL remains authoritative for versioning, ownership, hashes, artifact references, and lifecycle state; object storage holds binary artifacts only.
  - **Scope & purge boundaries:** Full paid PDF downloads and `EP-019` remain STEP-028; no payments or entitlement implementation in STEP-023; no AWS deployment or cloud spending now; STEP-023 includes durable, retryable external-object deletion handling for its canonical dossier and PDF artifacts on case purge (preserving database/object-storage consistency and crash recoverability per doc 06 §8), and STEP-030 may extend or generalize stored-file deletion for later capabilities.
- **Rationale:** Separating `dossier_artifacts` from `dossiers` avoids overloading `dossiers.storage_key` and gives each artifact independent integrity metadata; S3-compatible `DossierStoragePort` + AWS SDK v3 preserves portability (P-10) and enables zero-cloud-cost local development with RustFS; separate AWS account isolation prevents cross-product credit or blast-radius commingling.
- **Consequences:** Requires a STEP-023 schema migration adding `dossier_artifacts` while preserving existing `005_dossiers.sql` compatibility; object-storage writes/deletes must stay outside PostgreSQL transactions; STEP-023 case purge (and STEP-030's extended/generalized lifecycle purge) must durably delete external objects before PostgreSQL row purge with retries.
- **Security and operational implications:** Private buckets only; server-side ownership/entitlement enforcement before any artifact read; SHA-256 byte hash verification on retrieval; no AWS credentials in repo or local STEP-023 development; durable, retryable purge orchestration for external object deletion (`TH-22`).
- **Status:** Accepted — product owner approved 2026-12-12 (STEP-023 ratification).
- **Revisit when:** Storage backend requirements diverge from S3-compatible object storage, or legal retention policies (`OQ-011`) require archival lifecycle rules.

## ADR-014 Row-level security — OPEN
Status: OPEN — requires explicit decision. Defence-in-depth vs added complexity with serverless pooling. **Carry-over candidate:** the predecessor plan included row-level security (doc 01 R-3). Doc 06's lock order, purge role and webhook claim queries must be re-tested under RLS if adopted.

## ADR-015 Migration tool — Accepted

- **Context:** Database foundation (STEP-010) requires establishing schema migration infrastructure for PostgreSQL 16. The schema requires partial unique indexes, CHECK constraints, immutability triggers, fine-grained role privileges, and security-definer purge functions.
- **Problem:** Choose a migration strategy and toolchain that safely evolves the database schema without leaky abstractions or unnecessary dependencies.
- **Alternatives considered:**
  - **Option A (Chosen):** Numbered, forward-only plain-SQL migration files with a lightweight Node.js runner in `packages/persistence`, using PostgreSQL advisory locks (`pg_advisory_lock`) and SHA-256 checksum tracking in a dedicated metadata schema (`nimphy_meta.schema_migrations`).
  - **Option B (Carry-over candidate):** ORM-integrated migrations via Drizzle (`drizzle-orm` + `drizzle-kit`). While Drizzle supports PostgreSQL partial indexes and SQL migrations, plain SQL was selected because it provides one authoritative database schema, explicit PostgreSQL-specific DDL, and fewer unnecessary dependencies—avoiding ORM tooling churn before data-access repositories exist.
- **Decision:** Option A. Numbered, forward-only plain-SQL files (`001_initial_schema.sql`, etc.) executed by a lightweight Node.js runner using the standard `pg` driver (`pg@8.23.1`). Production schema evolution is forward-only; migration failures roll back the enclosing transaction. Test cleanup uses disposable databases rather than destructive down-migrations.
- **Rationale:** Plain SQL keeps DDL, indexes, triggers, and privileges unambiguous and bit-for-bit auditable in Git; avoids premature ORM coupling before repository requirements exist in STEP-012/013; aligns with P-01, P-02, P-04, and doc 06 §10.
- **Consequences:** Migrations are written in plain SQL; the runner handles advisory locking, checksum verification, and idempotent re-runs; repositories in later steps can use `pg` directly or evaluate query builders independently without coupling to migration tooling.
- **Security and operational implications:** Migrations execute within individual transactions under advisory locks to prevent concurrent execution; checksum mismatches fail closed; credentials are scrubbed from error output. Role creation is decoupled from runtime credentials.
- **Status:** Accepted — repository owner approved 2026-11-22.
- **Revisit when:** Schema scale or repository data-access patterns justify introducing a dedicated query builder or data-access library.

## ADR-016 ADR layout and reconciliation — OPEN
Status: OPEN — requires explicit decision. (a) Keep ADRs in this file; (b) split into `docs/adr/NNNN-*.md`. Also: if a pre-existing repository, research register, or validation report exists, reconcile this package against it and record superseded decisions here. **Re-checked 2026-11-03 and 2026-11-04: none exists in the workspace**; the only extra inputs are owner-stated predecessor plans, reconciled in doc 01 §12 (ADR-022).

## ADR-017 AI provider and model — OPEN
Status: OPEN — production provider selection explicitly deferred (owner direction, 2026-12-10). Do not select or integrate a production AI provider yet; select later via the evaluation set (quality, grounding pass-rate, cost, latency, data-retention terms). Until a provider is evaluated and explicitly approved, `FakeLlmAdapter` remains restricted to development and automated tests, and production AI generation must remain disabled.

## ADR-018 Entitlement scope and refund policy — Accepted

- **Context:** Dossier generation produces immutable, versioned snapshots associated with a specific calculation run (OQ-003 Closed 2026-12-10). Payment settlement, refunds, reversals, and case deletion all interact with `entitlements`, `orders`, and `business_cases` (doc 06 §4, §8; doc 08 §4, §6–7).
- **Problem:** Define the entitlement scope for `dossier_export`, the effect of verified refunds and payment reversals on active entitlements, the interaction with case deletion, and the invariant governing entitlement grant authority.
- **Options considered:**
  - Entitlement scope: per case (chosen); per revision; per case with N regenerations.
  - Refund/reversal behaviour: revoke active entitlement (chosen); flag without revoking.
- **Decision:**
  1. **Entitlement scope — Per case:** Approve `dossier_export` entitlement scoped to the user's business case. A single successful purchase covers eligible dossier exports associated with that case across its calculation runs, revisions, and regenerated dossier versions. This is not a per-revision or per-dossier purchase, and does not introduce subscriptions or recurring billing.
  2. **Refund policy:** Upon a verified refund, revoke the associated active entitlement with `revoke_reason = 'refund'`.
  3. **Reversal policy:** Upon a verified payment reversal, revoke the associated active entitlement with `revoke_reason = 'reversal'`.
  4. **Case deletion:** Require explicit `acknowledgePaidLoss = true` before deleting a case with an active entitlement (`409 ERR-LIFE-002` otherwise). In phase 1, atomically revoke the entitlement with `revoke_reason = 'case_deleted'` and expire eligible unpaid open orders. Case deletion does not initiate or imply a payment refund. An order in `CAPTURE_REQUESTED` must continue to block deletion with `409 ERR-LIFE-001`.
  5. **Grant authority invariant:** Entitlements are granted only after validated payment completion through the canonical `settleCapture` transaction, never from browser redirects or client-supplied data.
- **Rationale:** Matches the one-time purchase model (doc 02 §6), avoids penalizing users for iterating on assumptions or regenerating dossiers for the same case, and keeps entitlement state unambiguous under refunds, reversals, and two-phase deletion.
- **Consequences:** Exporting endpoints must check `status = 'active'` for `(user_id, case_id)` on every download; case deletion must enforce `ERR-LIFE-001` and `ERR-LIFE-002` before phase-1 revocation; already-downloaded files cannot be recalled.
- **Security and operational implications:** `settleCapture` is the sole grant path and runs under the `case → order → payment_event` lock order; `entitlements` enforces `CHECK (status = 'revoked' OR case_id IS NOT NULL)` so no active entitlement can outlive a purged case.
- **Status:** Accepted — owner approved 2026-12-13 (OQ-007 Closed; STEP-024 authorization).
- **Revisit when:** Legal/tax review (OQ-011, RISK-025) requires different refund/dispute handling, or validated market evidence justifies a new ADR amending MVP pricing scope.

---

## ADR-019 Webhook inbox: persist verified events, process atomically, retry safely — Proposed

- **Context:** PayPal delivers notifications at least once, may redeliver, and may deliver out of order. PayPal treats any non-2xx response as a failed delivery and retries up to 25 times over 3 days (doc 08 §0, verified 2026-11-04). The 0.1.0 design stored each event under a unique `paypal_event_id` before processing and returned success on a duplicate id.
- **Problem:** if processing failed after the row was stored, the retry hit the unique id, was treated as an already-processed duplicate, and the order or entitlement stayed unprocessed: a valid payment event could be silently lost.
- **Options considered:**
  - **A. One atomic transaction** (insert event and apply the payment change; roll back both on failure). Correct and simple, but failures leave no record, no attempt count, no stuck-event visibility, no quarantine of poison events, and recovery depends entirely on PayPal's finite retry window.
  - **B. Inbox (chosen):** persist the verified event (`RECEIVED`), then process in a separate atomic transaction that applies the business change and sets the event's final status together; record failures in a small follow-up transaction; retry through our own sweeper.
  - **C. Queue and worker infrastructure.** Same guarantees as B plus broker cost and operations; unjustified at MVP (ADR-009).
- **Decision:** B. Signature verification happens before anything is stored; only verified events are persisted. Duplicates are judged by `processing_status`, never by row existence. A claim with lease and attempt counter (`next_retry_at`, `attempt_count`) is committed before processing, so crashed attempts still consume budget and no `PROCESSING` status exists. Statuses: `RECEIVED`, `FAILED_RETRYABLE`, `PROCESSED`, `IGNORED`, `REJECTED`, `FAILED_TERMINAL`. A scheduled sweeper retries due events with `FOR UPDATE SKIP LOCKED` and backoff (proposal: 1 min, 5 min, 15 min, 1 h, 3 h, 6 h, 12 h; `max_attempts = 8`; *Assumption — not yet validated*). Terminal failures alert; operators `requeue` or `dismiss` with an audit entry. Unmappable `PAYMENT.CAPTURE.*` events are never ignored. Full design: doc 08 §5; schema: doc 06 §4.
- **Rationale:** durable record of every verified event; our own retry loop independent of PayPal's window; visible, monitorable states; safe under duplicates and concurrency (unique ids, lease, order row lock, unique entitlement per order); at most one entitlement per order under any interleaving.
- **Consequences:** one extra state machine and a scheduler dependency (minute-scale cadence on the chosen host); more tests (doc 08 §10); a `200 deferred` response stops PayPal's retries, so the sweeper is the retry guarantee and must be monitored.
- **Security and operational implications:** unverified requests never reach the database; raw bodies hold payer PII, so processing reads only the allow-listed `summary` and `raw_body` is redactable; alerts for oldest unprocessed event age, terminal and rejected events, and the two entitlement invariants; runbook for terminal failures (doc 08 §5.10); operator actions are authenticated, audited and not public.
- **Status:** Proposed. **Revisit when:** sweeper cadence cannot meet recovery goals, event volume makes polling inefficient (then a queue, ADR-009), or PayPal changes delivery or verification behaviour.

## ADR-020 Canonical PayPal capture — Proposed

- **Context:** the Orders v2 flow requires the merchant server to capture an approved order (PayPal's recommended server flow, doc 08 §0). The 0.1.0 text said the server captures but left the trigger OPEN.
- **Problem:** choose exactly one capture initiator so a buyer is charged at most once, no uncontrolled second path can capture, and the browser redirect is never evidence of payment.
- **Options considered:** **O1** the server captures on the return request (single initiator, immediate UX, but the redirect itself must not be trusted); **O2** a verified approval webhook triggers capture (works without a browser, but capture becomes a side effect of notification retries and duplicates, and may charge a buyer who has left); **O3** an explicit authenticated, owner-only server endpoint `POST /orders/{id}/capture` (EP-023) called by the return page, with webhooks and reconciliation never capturing; **O4** PayPal-side auto-capture (support unverified, weaker control).
- **Decision:** O3. EP-023 is the only code path that calls PayPal's capture; the port method is referenced by one use-case, enforced by an import rule and a test. EP-023 reads the order from PayPal with server credentials, validates approval, amount, currency and payee, moves the order to `CAPTURE_REQUESTED` by compare-and-set under the order row lock (lock order `case → order → event`), then makes one capture call with a deterministic `PayPal-Request-Id` (UUIDv5 of call type and order id, at most 38 characters). Ambiguous outcomes are resolved by reading PayPal, never by blind re-capture. Payment facts then flow into **one** `settleCapture` from three server-side authenticated sources: our own capture response, a signature-verified webhook, our own authenticated read; the entitlement is granted in the same transaction that sets the order `COMPLETED`. Reconciliation never captures; a read-only path expires `CAPTURE_REQUESTED` orders that have no PayPal capture after TTL plus grace. Flow, the twelve answers, sequence diagrams and failure cases: doc 08 §3–4, §6, §8.
- **Rationale:** a single, user-bound, synchronous initiator is easy to make idempotent and to test; using our own authenticated capture response as evidence removes needless waiting while staying server-side; webhooks remain the independent confirmation channel and the only source for refunds and reversals.
- **Consequences:** a buyer who approves at PayPal and closes the tab is not charged and must return or reorder (conversion cost, RISK-037); the brief's wording "payment verified through authenticated webhooks" is widened to include the other two server-side sources (**owner decision required**); PayPal's request-id retention is undocumented, so correctness never relies on it alone.
- **Security and operational implications:** no amount, token or payer id is accepted from the browser; redirect parameters are ignored; OAuth client credentials are server-only and never logged; duplicate-capture and mismatch cases alert; unexpected captures are `REJECTED` and flagged for an operator refund decision; the checkout kill switch never blocks EP-023 or settlement.
- **Status:** Proposed (supersedes ADR-008 in part). **Revisit when:** PayPal documents order validity and auto-capture behaviour in a way that changes the trade-off, conversion loss from abandoned approvals is material, or a JS-SDK flow is adopted (it must still call EP-016 and EP-023).

## ADR-021 Data lifecycle: two-phase deletion with tombstone and minimised financial records — Proposed

- **Context:** users must be able to delete cases and accounts, while some payment records may need to be retained. The 0.1.0 design combined cascade deletion with non-null foreign keys from `orders` and `entitlements`, which would either block deletion or destroy payment records. No legal retention period has been established (OQ-011).
- **Problem:** define deletion so content is erased, financial and audit facts survive in minimal form, every foreign key stays valid, and no retention period is invented.
- **Options considered:** hard delete with `CASCADE` (destroys payment records or is blocked); soft delete only (keeps personal content indefinitely); anonymise orders and drop the user row (needs nullable owner keys and loses a stable key for reconciliation); **two-phase deletion with a tombstoned user row, content purge and `RESTRICT`/`SET NULL` financial links (chosen)**.
- **Decision:** phase 1 (one transaction, immediate): hide the case or account (`pending_deletion`, 404 everywhere), revoke active entitlements, expire unpaid open orders; refused with `ERR-LIFE-001` while a payment is in flight and with `ERR-LIFE-002` unless loss of paid access is acknowledged. Phase 2 (resumable purge): delete stored files, then content rows by cascade, redact payer data in `payment_events.raw_body` for final events, delete the identity at the identity provider, remove the user row only if the user has no orders, otherwise tombstone it (no PII, `CHECK`-enforced). `orders.case_id` and `entitlements.case_id` become null; `orders.user_id` and `entitlements.user_id` are `RESTRICT` against the retained tombstone; `ai_invocations` are content-free and anonymised; `audit_log` has no foreign keys and holds ids and codes only. Backups: deleted data persists until backups expire; a deletion ledger (ids only) outside the primary database is replayed on every restore. Answers to the eleven required questions: doc 06 §8.2; ER diagram: doc 06 §2; state machines: doc 06 §8.3.
- **Rationale:** erases what users own while preserving the minimum needed for disputes, reconciliation and audit; schema constraints rather than application discipline prevent orphaned or active-but-caseless entitlements; the purge is idempotent and observable.
- **Consequences:** a tombstone row remains for users with orders; deleting a paid case revokes access without refund (ADR-018 Accepted / OQ-007 Closed 2026-12-13); no undo or cooling-off (OQ-012); retention periods remain OPEN, so the safe default is to keep only the minimised records and run no age-based deletion; the privacy notice must disclose backup persistence (legal text OPEN).
- **Security and operational implications:** no deletion code runs in the webhook path; the purge role is the only role allowed to delete immutable content tables; pending-deletion age and failed purge attempts alert; no legal compliance is claimed; whether pseudonymous ids count as personal data is a legal question (RISK-036).
- **Status:** Proposed. **Revisit when:** legal review sets retention periods, the identity provider is chosen (ADR-011), dossier storage is decided (ADR-013), or row-level security is adopted (ADR-014).

## ADR-022 Evidence governance and validation-gated scope — Proposed

- **Context:** the market-validation verdict is VALIDATE FURTHER; the research register, report and decisions register were unavailable; earlier owner-stated predecessor plans (subscriptions, agency tier, free tools, a 24-document set) conflict with the current brief (doc 01 §12).
- **Problem:** stop commercial hypotheses and superseded plans drifting into requirements, and give a deterministic rule for which source wins.
- **Options considered:** ignore the predecessor plans (loses carry-over candidates and hides conflicts); merge them silently (violates scope); register conflicts explicitly with a precedence rule (chosen).
- **Decision:** adopt the precedence rule in doc 00 §5 (the owner's current instruction; then research documents for market facts; then this package for architecture; then `DESIGN.md` for implementation state; unresolved conflicts become OPEN items). Keep the evidence register (doc 01 §12.1) as the only place that states what is validated. Scope exclusions (doc 02 §6) carry an evidence status; adding any excluded item requires new evidence plus an ADR. Predecessor technical choices are carry-over *candidates* only (ADR-010/014/015, OQ-014); the owner-approved one-time dossier purchase (no subscriptions, no credits) is the pricing model; billing automation is deferrable behind the concierge gate (OQ-008).
- **Rationale:** keeps the architecture honest about uncertainty and prevents scope creep without discarding useful prior thinking.
- **Consequences:** more reconciliation work when the real research documents are found (OQ-001); some decisions stay OPEN until the owner confirms carry-overs.
- **Security and operational implications:** none directly; reduces the risk of building unneeded, legally unreviewed features such as KDP report ingestion.
- **Status:** Proposed. **Revisit when:** the research register or validation report is located, validation produces evidence for or against H-1 to H-5, or the owner confirms or rejects the carry-over candidates.

## ADR-023 Calculation reproducibility, canonical results hash, and trace separation — Accepted

- **Context:** NFR-001 and NFR-014 require identical inputs, Rule Pack, and engine version to produce identical output bytes. `calculation_runs` stores both `results` and `trace` (`jsonb`), and `@nimphy/domain` provides RFC 8785 JCS canonicalization (`hashCanonicalJson`).
- **Problem:** Define the exact canonical envelope hashed into `calculation_runs.results_hash` so presentation changes or engine upgrades do not silently invalidate historical runs, while keeping traces immutable and persisted.
- **Options considered:** (a) Hash the entire API response including `disclaimer`, `createdAt`, and `trace` (rejected: presentation text or trace formatting changes would alter `results_hash`); (b) Hash only raw financial numbers without Rule Pack or input provenance (rejected: loses cryptographic binding to inputs and rules); (c) **Hash a versioned canonical envelope (`resultsHashSchemaVersion: 1`) using RFC 8785 JCS excluding presentation-only fields and excluding `trace` (chosen)**.
- **Decision:** Compute `results_hash = hashCanonicalJson(envelope)` over `resultsHashSchemaVersion: 1`, `revisionId`, `inputsHash`, `inputsSchemaVersion`, UTC `asOf` (`YYYY-MM-DD`), `requestParamsHash`, normalized `sensitivityDrivers`, `rulePack` (`id`, `packKey`, `version`, `contentHash`, `marketplace`, `format`, `currency`), `engineVersion`, and normalized financial `results`. Exclude presentation-only fields (`disclaimer`, `isIllustrative`, `createdAt`, `runId`, `missingEvidence`). Persist `trace` immutably in `calculation_runs.trace`, excluded from `results_hash`; a separate `trace_hash` is reserved only as a future option if independent trace verification is needed.
- **Rationale:** Separates financial reproducibility from UI/copy changes; preserves historical runs across `engine_version` upgrades via `(revision_id, engine_version, request_params_hash)` uniqueness; reuses existing RFC 8785 JCS hashing.
- **Consequences:** Presentation copy updates never break run hashes; engine upgrades create new rows without mutating historical runs.
- **Security and operational implications:** `results_hash` supports deterministic integrity verification against the defined canonical envelope, and append-only database controls (`trg_calculation_runs_immutability` plus `nimphy_app` privilege restrictions) provide additional protection against ordinary application-level mutation. However, SHA-256 alone does not protect against an actor who can rewrite both the stored results and `results_hash`: a database owner or superuser remains outside this protection boundary. In addition, `trace` tampering is not independently detected by `results_hash`; `trace_hash` remains deferred.
- **Status:** Accepted — repository owner approved 2026-11-28. **Revisit when:** independent cryptographic verification of `trace` is required (`trace_hash`).

## ADR-024 Revision-level Rule Pack pinning and natural request idempotency — Accepted

- **Context:** EP-009 is naturally idempotent (doc 07 §3), and `selectRulePack` selects the highest SemVer `'published'` Rule Pack matching `(marketplace, format, currency, asOf)`. Publishing a newer Rule Pack or retiring an older one could otherwise cause retries or concurrent requests on the same revision to resolve different Rule Packs.
- **Problem:** Guarantee that retries and concurrent calculation requests on a `case_revision` converge on the same Rule Pack and persisted run, while allowing intentional recalculation under new rules and ensuring audit logs are never duplicated on idempotent replays or race losses.
- **Options considered:** (a) Select Rule Pack fresh on every EP-009 call (rejected: concurrent publish/retire races break determinism); (b) Pin Rule Pack at `case_revisions` creation time (rejected: couples revision saving to Rule Pack availability); (c) **Pin one immutable Rule Pack per revision in `revision_rule_pack_selections` atomically on the first calculation run, key natural idempotency by `(revision_id, engine_version, request_params_hash)`, and gate `calculation.run_completed` audit writes on winning `INSERT ... RETURNING` (chosen)**.
- **Decision:** Enforce `revision_rule_pack_selections (revision_id PK, rule_pack_id, selected_as_of, created_at)` with an immutability trigger (`UPDATE` forbidden; `DELETE` only under `nimphy.allow_purge = 'on'`). Retries check `calculation_runs` by `(revision_id, engine_version, request_params_hash)` before Rule Pack selection. Pure calculation may run outside the database transaction, but a single atomic transaction establishes or verifies the pinned selection (`INSERT ... ON CONFLICT (revision_id) DO NOTHING` + re-read) and persists the successful `calculation_runs` row (`INSERT ... ON CONFLICT (revision_id, engine_version, request_params_hash) DO NOTHING RETURNING ...`). Only the transaction that successfully inserts a new `calculation_runs` row (indicated by a row returned from `INSERT ... RETURNING`) writes `calculation.run_completed` via `public.nimphy_write_audit_log(...)` in the same transaction. A transaction that loses the `calculation_runs` unique-key race (no row returned from `INSERT ... RETURNING`) must roll back/discard its stale result, fetch the winning persisted run, and return it without writing another audit event. Failed calculations must never commit a Rule Pack selection. If concurrent requests select different Rule Pack candidates, the request that loses the selection race rolls back without inserting a run, discards its stale calculation result, loads the winning pinned Rule Pack by ID (including if its status has subsequently become `retired`), recomputes, and only then enters the persistence transaction. `asOf` is derived from `revision.createdAt` normalized to UTC `YYYY-MM-DD` with no caller override. Retired Rule Packs remain usable for historical pinned calculations; recalculation under new rules requires a new `case_revision`.
- **Rationale:** Guarantees deterministic convergence under concurrency, prevents duplicate `calculation.run_completed` audit events on replays or race losses, and preserves historical reproducibility even after Rule Pack retirement.
- **Consequences:** Requires Migration 003 (`revision_rule_pack_selections` and `calculation_runs.request_params_hash`); users create a new revision to adopt newly published Rule Packs.
- **Security and operational implications:** Prevents caller-supplied `asOf` manipulation, eliminates race conditions during Rule Pack publication/retirement, and guarantees atomic 1-to-1 correspondence between genuinely new `calculation_runs` rows and `calculation.run_completed` audit records.
- **Status:** Accepted — repository owner approved 2026-11-28. **Revisit when:** explicit user-initiated "recalculate with latest rules on same revision" is ever requested (would violate P-04 revision immutability).

## ADR-025 Sensitivity request configuration and strict perturbation semantics — Accepted

- **Context:** `@nimphy/calc-engine` (`SensitivityInput`) accepts `drivers` from `['units', 'listPriceMinor', 'costVariancePercent']` with domain-specific absolute perturbations (`number` safe integer for `units` and `listPriceMinor`, exact decimal `string` for `costVariancePercent`), whereas doc 07 §4 previously showed an illustrative `driver: "listPrice"`, `perturbationPct: 10` example.
- **Problem:** Align EP-009's public request contract, validation, and `request_params_hash` with the actual `calc-engine` contract without inventing server-side defaults.
- **Options considered:** (a) Add percentage-based perturbation conversion in the API layer (rejected: introduces rounding ambiguity and diverges from `calc-engine` golden fixtures); (b) Supply default perturbations when omitted (rejected: hides user assumptions, violating P-07); (c) **Require explicit `sensitivityDrivers` matching the exact engine perturbation types and absolute semantics (chosen)**.
- **Decision:** EP-009 requires a JSON body with `sensitivityDrivers` (1 to 3 unique drivers: `units`, `listPriceMinor`, `costVariancePercent`) using exact engine types and strict unknown-field rejection (`422 ERR-VAL-001` / `ERR-VAL-002`). No server-side perturbation defaults are invented. `request_params_hash` hashes `{ requestParamsSchemaVersion: 1, sensitivityDrivers: normalizedSensitivityDrivers }` via `hashCanonicalJson`, sorting drivers by `driver` UTF-16 code-point order and normalizing `costVariancePercent` to canonical decimal string.
- **Rationale:** Direct parity with `@nimphy/calc-engine` eliminates translation drift and preserves exact rational arithmetic.
- **Consequences:** Clients must supply explicit `sensitivityDrivers` and valid `listPrice.value.amountMinor === scenarios.base.listPriceMinor`.
- **Security and operational implications:** Strict schema validation and unknown-field rejection prevent parameter pollution and hash-bypass attacks.
- **Status:** Accepted — repository owner approved 2026-11-28. **Revisit when:** new sensitivity drivers are added to `calc-engine` (requires incrementing `requestParamsSchemaVersion`).

## ADR-026 Least-privilege Rule Pack publishing via dedicated function-owner role — Accepted

- **Context:** STEP-010 established `NOLOGIN` functional roles (`nimphy_migrator`, `nimphy_app`, `nimphy_purge`) with `INHERIT FALSE, SET TRUE` login principals and revoked direct `INSERT`/`UPDATE`/`DELETE` on `rule_packs` from `nimphy_app`.
- **Problem:** Enable operator Rule Pack publication (FR-023) without granting `nimphy_operator` or `nimphy_app` direct `INSERT` on `rule_packs` or migration/schema ownership privileges, and without leaving any permanent privilege-escalation path to the function-owner role.
- **Options considered:** (a) Grant `INSERT` on `rule_packs` directly to `nimphy_operator` (rejected: bypasses structural/hash validation and atomic audit logging); (b) Own the publish function by `nimphy_migrator` (rejected: unnecessarily couples runtime operator execution to schema-owner privileges); (c) **Introduce a dedicated `NOLOGIN` function-owner role `nimphy_rule_publisher` owning `public.nimphy_publish_rule_pack(...)` (`SECURITY DEFINER`) with `EXECUTE` granted solely to `nimphy_operator`, invoked from a protected GitHub Actions publishing runtime (chosen)**.
- **Decision:**
  - **Roles & service-only credential boundary:** Provision `nimphy_operator` (`NOLOGIN`), `nimphy_operator_login` (`LOGIN`, `INHERIT FALSE, SET TRUE`), and `nimphy_rule_publisher` (`NOLOGIN`, no schema/migration ownership, no unintended role memberships). The Rule Pack publishing runtime is a protected GitHub Actions publishing workflow restricted to trusted protected branches/tags and approved environments, with `nimphy_operator_login` stored exclusively as a service-only credential in protected GitHub Environment Secrets; secrets must never be exposed to untrusted pull-request code. Human operators must not receive database publishing credentials or obtain direct SQL/PostgreSQL publishing access.
  - **Trusted TypeScript publisher & narrow SQL gate:** The trusted TypeScript publisher CLI runs `parseRulePack` and `verifyRulePackContentHash` (`@nimphy/rules`) before invoking the database function, and connects using `createDatabasePool({ role: 'nimphy_operator' })` (`SET ROLE nimphy_operator`). Once privileged post-migration finalization completes, `nimphy_rule_publisher` owns `public.nimphy_publish_rule_pack(...)` (`SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE ALL FROM PUBLIC`, `GRANT EXECUTE TO nimphy_operator`, with schema-qualified references to `public.rule_packs` and `public.nimphy_write_audit_log(...)`) and holds `USAGE` on `public`, `SELECT, INSERT` on `public.rule_packs`, and `EXECUTE` on `public.nimphy_write_audit_log`. The only explicit non-owner `EXECUTE` grant is to `nimphy_operator` (the function owner `nimphy_rule_publisher` inherently retains ownership privileges). Neither `nimphy_app` nor `nimphy_operator` holds direct `INSERT`, `UPDATE`, or `DELETE` privileges on `public.rule_packs`.
  - **SQL defense-in-depth guards:** SQL checks inside `public.nimphy_publish_rule_pack(...)` are defense-in-depth guards, not substitutes for TypeScript structural validation or RFC 8785 JCS verification. The SQL function enforces `status = 'published'`, `content_hash ~ '^sha256:[0-9a-f]{64}$'`, `jsonb_typeof(content) = 'object'`, presence of required top-level `content` keys (e.g., `rounding`, `royalty`, `limits`), required publication metadata (`pack_key`, `version`, `marketplace`, `format`, `currency`, `effective_from`, `source_ref`, `source_retrieved_at`), and database constraints (`effective_to IS NULL OR effective_to > effective_from`).
  - **Publication idempotency & immutability:** The unique `(pack_key, version)` constraint is the concurrency-safe identity boundary. Concurrent publication is handled via `INSERT ... ON CONFLICT (pack_key, version) DO NOTHING RETURNING ...` plus re-read on conflict (not merely a pre-insert lookup). On conflict, the function compares the complete immutable artifact metadata—`pack_key`, `version`, `content`, `content_hash`, `marketplace`, `format`, `currency`, `effective_from`, `effective_to`, `source_ref`, `source_retrieved_at`, and `status` (excluding generated `id` and `created_at` timestamps, and respecting PostgreSQL `jsonb` semantic equality without claiming byte-for-byte preservation of original JSON formatting). An identical existing artifact returns the existing record without inserting another row or writing another `rule_pack.published` event; a conflicting artifact with the same `(pack_key, version)` fails closed. Only a genuinely new publication writes `rule_pack.published` atomically via `public.nimphy_write_audit_log(...)`.
  - **Safe three-stage lifecycle & ownership transfer without privilege escalation:**
    1. **Administrative bootstrap (before migrations):** Provision `nimphy_operator` (`NOLOGIN`), `nimphy_operator_login` (`LOGIN`, `INHERIT FALSE, SET TRUE`), and `nimphy_rule_publisher` (`NOLOGIN`, no schema/migration ownership, no unintended role memberships). Do not establish any permanent role-membership path permitting `nimphy_migrator`, `nimphy_migrator_login`, `nimphy_operator`, `nimphy_operator_login`, or `nimphy_app` to assume `nimphy_rule_publisher`.
    2. **Migration 003 (running as `nimphy_migrator`):** Create `public.nimphy_publish_rule_pack(...)` as `SECURITY DEFINER` with `SET search_path = public, pg_temp` and revoke execution from `PUBLIC` in the same transaction. **Do not grant `EXECUTE` to `nimphy_operator` while the function is still owned by `nimphy_migrator`**, and do not leave any other unintended caller with execution access. An ordinary migration role (`nimphy_migrator`, `NOSUPERUSER NOCREATEROLE`) cannot transfer ownership to `nimphy_rule_publisher` without membership and schema privileges, and permanent membership must not be granted to `nimphy_migrator` as a workaround. Future modifications or replacement of the publishing function must follow this same privileged ownership-controlled procedure.
    3. **Privileged post-migration finalization (administrative `SUPERUSER` / DBA principal):** PostgreSQL superusers can change function ownership without assuming the new owner role. In a single administrative transaction, execute `ALTER FUNCTION public.nimphy_publish_rule_pack(<exact argument types>) OWNER TO nimphy_rule_publisher;`, ensure `PUBLIC` has no `EXECUTE` permission, grant `EXECUTE` only to `nimphy_operator` (the only explicit non-owner `EXECUTE` grant, while `nimphy_rule_publisher` inherently retains ownership privileges), and verify `proowner`, `prosecdef`, `proconfig`, the effective function ACL, and the three functional roles (`nimphy_operator`, `nimphy_operator_login`, `nimphy_rule_publisher`) plus their membership graph. **Fail closed** if any verification fails: the deployment must fail, `nimphy_operator` must remain unable to execute the function in its temporary `nimphy_migrator` ownership state, publication must remain unavailable, and deployment must never silently continue with weaker privileges.
    - **Deployment ordering & explicit prerequisite:** At the time of this ADR (2026-11-28), `.github/workflows/ci.yml` executed `pnpm db:bootstrap` (`scripts/db-bootstrap.mjs`) *before* `pnpm db:migrate` (`scripts/db-migrate.mjs`) against an ephemeral CI `postgres:16` service container, and no protected post-migration deployment workflow, protected GitHub Environment, or administrative `SUPERUSER` / DBA credential was wired in the repository. A protected post-migration finalization step (and extending `bootstrap.sql` / `bootstrap.ts` to provision and audit `nimphy_operator`, `nimphy_operator_login`, and `nimphy_rule_publisher`) is an explicit deployment prerequisite. Administrative credentials must never be exposed to untrusted pull-request workflows or to the Rule Pack publisher runtime (`nimphy_operator_login`). *(STEP-024 follow-up, 2026-12-14: `.github/workflows/ci.yml` was updated to run `pnpm db:bootstrap` before `pnpm db:migrate` across a PostgreSQL matrix of `18.6` (`primary`) and `16.16` (`compatibility`) service containers.)*
- **Rationale:** Enforces P-06 least privilege: operator connections can only publish valid, audited Rule Packs through a single narrow gate, while keeping `nimphy_rule_publisher` isolated from schema ownership and migration execution.
- **Consequences:** Bootstrap (`bootstrap.sql`, `bootstrap.ts`), CI/deployment provisioning, and Migration 003 must coordinate so ownership transfer occurs via a controlled privileged operation without permanent role escalation.
- **Security and operational implications:** Zero direct `rule_packs` write access for application or operator logins; `nimphy_rule_publisher` cannot alter schema or delete data. **Honest threat boundary:** Compromise of the protected GitHub Actions publishing runtime or the `nimphy_operator_login` service credential could bypass the TypeScript CLI (`parseRulePack` / `verifyRulePackContentHash`) and invoke `public.nimphy_publish_rule_pack(...)` directly within the limits of the SQL defense-in-depth guards. This design does **not** protect against a compromised `nimphy_operator_login` credential, a database owner, or a superuser.
- **Status:** Accepted — repository owner approved 2026-11-28 (the privileged DBA finalization procedure is a mandatory STEP-013 implementation and deployment deliverable). **Revisit when:** post-migration privileged provisioning is wired and operator tooling requires Rule Pack retirement (`retired` status transition) via a separate narrowly scoped function.

---

## ADR-027 Subscription-only commercial model, multi-provider recurring billing, and STEP-025 transition — Proposed

- **Context:**
  - Historical decisions (`ADR-018` Accepted 2026-12-13, `ADR-022`, `OQ-007`, and `docs/architecture/02-product-scope-and-requirements.md` §6) restricted Nimphy to one-time per-case `dossier_export` purchases using PayPal Orders v2.
  - `STEP-024` (Migration `007_payments_schema.sql`, `order-state-machine.ts`, `settle-capture.ts`, `webhook-backoff.ts`) and `STEP-025` (`PayPalPort`, `PayPalSandboxAdapter`, `FakePayPalAdapter`, `PgOrderRepository`, `EP-015`/`EP-016`/`EP-017`, `DossierCheckoutPanel`) implemented the one-time Orders v2 foundation up to sandbox order creation.
  - On 2026-12-15, the repository owner confirmed a commercial pivot: Nimphy is an **individual-operated business** targeting **India and international** customers with a **subscription-only** revenue model (automatic renewal, monthly and annual billing intervals), using **UPI AutoPay** in India and **PayPal Subscriptions** internationally (subject to provider eligibility and approval).
- **Problem:**
  1. How to adopt subscription-only billing without corrupting historical one-time `orders`, `payment_events`, `entitlements`, or `STEP-025` audit/implementation records.
  2. How to transition `STEP-025` (PayPal Orders v2) cleanly with minimal architectural disruption.
  3. How to model recurring billing, payment execution, and merchant bank settlement independently across heterogeneous providers (Indian UPI AutoPay vs PayPal Subscriptions).
- **Options considered:**
  - **Option A — Force subscriptions into the existing one-time `orders` state machine:** Rejected. `orders` (`CREATED → APPROVAL_PENDING → APPROVED → CAPTURE_REQUESTED → COMPLETED`) and `entitlements` (`UNIQUE (order_id)`, per-case `case_id`) are structurally bound to single-capture Orders v2 flows and per-case unlocks. Overloading them breaks P-04 immutability, P-03 traceability, and `settleCapture` invariants.
  - **Option B — Delete or rewrite `STEP-025` in place:** Rejected. Destroys historical auditability and throws away reusable OAuth2, HTTP timeout/redaction, UUIDv5, and webhook-inbox infrastructure.
  - **Option C (Chosen) — Introduce a separate subscription aggregate, recurring-payment ledger, and merchant-settlement model; extract reusable `STEP-025` infrastructure into shared payment-provider components; retire customer-facing one-time checkout while preserving historical one-time records and entitlements.**
- **Decision:**
  1. **Commercial model:** Adopt **subscription-only** (monthly and annual automatic renewals) as Nimphy's intended commercial model, superseding the one-time-only commercial restriction in `ADR-018`, `ADR-022`, and `doc 02 §6` for all future customer-facing offerings. New one-time dossier checkout will not be part of the subscription-only offering.
  2. **Preservation of historical records (`ADR-018` & `007_payments_schema.sql`):** Historical `orders`, `payment_events`, `entitlements`, and `settleCapture` records and invariants remain intact and immutable. Existing one-time `entitlements` are **not** silently reinterpreted as subscriptions; their validity for previously purchased cases remains governed by `ADR-018` (`active` until `refund`, `reversal`, `case_deleted`, `account_deleted`, or `operator` revocation). Because `STEP-024`/`STEP-025` do **not** implement `resolveCapture`, `captureOrder`, or a TTL/expiry worker, open/pending historical orders (`APPROVAL_PENDING`, `APPROVED`, `CAPTURE_REQUESTED`) must **not** be blindly expired solely by `expires_at` without inspecting their remote PayPal state via read-only `getOrder` reconciliation (only `CREATED` orders never sent to PayPal can expire on `expires_at` alone).
  3. **STEP-025 transition (Extract & Retire):** Retain `STEP-025` as the accurate historical record of what was built. Before retiring the customer-facing one-time checkout UI (`DossierCheckoutPanel`) and one-time order creation (`EP-016`), extract genuinely provider-neutral utilities (`PaymentError` base + `PaymentConfigError` + `redactString`, generic `computeUuidV5`, `fetchWithTimeout`, `webhook-backoff.ts`, and `payment_events` claim/lease inbox patterns) behind shared contracts (`SubscriptionProviderPort`), while keeping PayPal-specific OAuth2 caching, `/v1/notifications/verify-webhook-signature`, PayPal error mapping, and `NIMPHY_PAYPAL_REQUEST_NAMESPACE` / `PayPal-Request-Id` derivation isolated to PayPal. Do not force heterogeneous provider protocols into one implementation. Keep Orders v2 `createOrder`, `getOrder`, `captureOrder`, `settleCapture`, and per-case `entitlements` strictly legacy-only—never mistake them for subscription support.
  4. **Provider strategy (conditional on eligibility):**
     - **India (UPI AutoPay):** Evaluate **Cashfree** and **Razorpay** for individual-operated business KYC, separate PSP mandate-registration and merchant-account enablement conditions, UPI AutoPay mandate creation/authorisation (dynamic QR only if explicitly supported for mandate auth by the chosen PSP), compliance with RBI's *Digital Payments – E-Mandate Framework, 2026* (issued April 21, 2026: 24-hour pre-debit notification and ₹15,000 general per-transaction threshold for recurring transactions without additional AFA—above which AFA is required—with ₹1 lakh exceptions limited to specified RBI framework categories and not ordinary SaaS subscriptions), monthly/annual debits, pause/revoke/cancel webhooks, retry behaviour (distinguishing Cashfree's default API policy of up to three retries for eligible temporary failures from its broader marketing claim of up to nine retries, without hard-coding nine retries into Nimphy, and confirming in `STEP-026`), and settlement reporting. All provider capabilities remain conditional on actual merchant onboarding and approval (`STEP-026`).
     - **International (PayPal Subscriptions):** Evaluate PayPal Subscriptions API (`/v1/catalogs/products`, `/v1/billing/plans`, `/v1/billing/subscriptions`, `BILLING.SUBSCRIPTION.*`, `PAYMENT.SALE.*`) for an India-based individual-operated business, including INR non-support, cross-border export rules, RBI Purpose Codes, FIRA/FIRC documentation, and potential partner/product approval. International subscription sales remain **blocked/deferred** until PayPal Subscriptions (or an explicitly approved alternative) is confirmed eligible.
  5. **Independent state machines:** Model **Subscription**, **Recurring Payment**, and **Merchant Settlement** as three separate lifecycles (doc 08 §12–§14). Customer access follows verified subscription/payment state and documented access policy—never merchant bank-settlement status.
  6. **Unresolved owner decisions:** Pricing, plan benefits/tiers, free vs paid boundaries, trial policy, usage limits, billing-period timezone, retry/grace-period durations, cancellation timing, upgrade/downgrade proration, refund policy, account-deletion interaction, and historical one-time purchaser treatment remain **OPEN** and must be ratified in `STEP-027` before subscription billing implementation.
- **Rationale:** Preserves P-03 traceability, P-04 immutability, P-06 least privilege, and P-10 reversibility; prevents coupling recurring billing to PayPal Orders v2; and avoids assuming unverified PSP onboarding or API access.
- **Consequences:** Requires new database migrations for subscription plans, mandates/subscriptions, recurring payments, subscription entitlements, and settlement records; requires retiring `EP-015`/`EP-016` and `DossierCheckoutPanel` once subscription checkout is ready; leaves `STEP-025` code untouched during this documentation/architecture phase.
- **Security and operational implications:** Payment verification remains strictly server-side (INV-13); webhook signature verification differs by provider (PayPal postback/CRC32 vs Cashfree `x-webhook-signature` vs Razorpay HMAC-SHA256 `X-Razorpay-Signature` on raw body); settlement reconciliation must track gross, fees, FX, and net payout separately from user access.
- **Status:** Proposed — awaiting owner ratification of provider selection (`STEP-026`) and product/entitlement policy (`STEP-027`).
- **Reconciliation Note (2026-12-21):** The owner-approved commercial direction of **2026-12-21** (`ADR-028` Accepted) confirms a **subscription-only** model with **exactly three plans** (`Free`, `Creator`, `Publisher`; monthly and annual billing for paid plans) and explicitly prohibits one-time purchases, per-dossier payments, and pay-per-export products. `STEP-025` target scope is revised to **Subscription-First Commercial Foundation**, and the legacy PayPal Orders v2 implementation is retained solely as historical unapproved code requiring reconciliation/retirement in `STEP-029` and `STEP-038`. `ADR-027` remains **Proposed** until provider eligibility (`STEP-026`, `OQ-018`) and subscription product/quota/lifecycle policies (`STEP-027`, `OQ-015`–`OQ-017`) are resolved. See [ADR-027 Decision Brief](../adr-027-decision-brief.md) for provider and regulatory research.
- **Revisit when:** Provider onboarding/eligibility is confirmed or rejected, or owner finalizes subscription pricing, trial, cancellation, and entitlement policies.

---

## ADR-028 Subscription-only commercial model (Free, Creator, Publisher) and prohibition of one-time purchases — Accepted

- **Context:** `ADR-018` (`Accepted` 2026-12-13) established per-case one-time `dossier_export` entitlements for PayPal Orders v2, and an interim 2026-12-20 draft explored coexisting one-time and subscription purchases. On **2026-12-21**, the repository owner established the definitive commercial strategy for Nimphy across all six product pillars (`DISCOVER → VALIDATE → CALCULATE → CREATE → PRODUCE → OPTIMISE`).
- **Problem:** Align the authoritative ADR history with the owner-approved subscription-only commercial model without silently altering accepted `ADR-018` history, and redefine `STEP-025`'s target deliverable.
- **Options considered:**
  - **Option A — Coexisting one-time + subscription purchases:** Rejected by owner directive (2026-12-21).
  - **Option B (Chosen) — Subscription-only three-plan model (`Free`, `Creator`, `Publisher`), explicitly prohibiting one-time customer-payment products, and revising `STEP-025` target scope to Subscription-First Commercial Foundation.**
- **Decision:**
  1. **Subscription-only commercial model:** Nimphy's commercial model is **subscription-only** with **exactly three plans**: `Free` (permanent free tier with meaningful `CALCULATE` access and limited calculations), `Creator` (paid monthly or annual subscription), and `Publisher` (paid monthly or annual subscription).
  2. **Explicitly prohibited offerings:** One-time purchases, per-dossier payments, pay-per-export purchases, standalone one-time calculation purchases, and other one-time customer-payment products are prohibited.
  3. **Superseding `ADR-018` without rewriting history:** `ADR-018` (`Accepted` 2026-12-13) is preserved intact as the historical record for `STEP-024` (`007_payments_schema.sql`), and is **superseded for all product offerings** by `ADR-028` and `ADR-027` (`Proposed`).
  4. **Revised `STEP-025` target scope:** `STEP-025` is redefined as **Subscription-First Commercial Foundation** (three-plan catalogue, monthly/annual paid definitions, subscription domain contracts, provider-independent subscription records, shared entitlement/plan-access architecture, subscription lifecycle foundations, secure provider abstraction, application-level billing boundaries, and tests). Existing uncommitted PayPal Orders v2 code is classified as historical unapproved implementation requiring reconciliation/retirement (`STEP-029`, `STEP-038`), not completed `STEP-025`.
  5. **Open commercial/technical decisions preserved:** Final pricing, `Free` calculation quota, `Creator` vs `Publisher` boundaries, AI credits/limits, trials, discounts, cancellation/grace/refund policies (`OQ-015`, `OQ-016`), India UPI AutoPay PSP selection & PayPal Subscriptions eligibility (`OQ-018`), and production AI provider (`ADR-017`) remain **OPEN** / **Proposed**.
- **Rationale:** Establishes one coherent, provider-independent subscription and entitlement architecture across all six pillars without fragmenting into one-time checkout flows.
- **Consequences:** `STEP-025` must be implemented against subscription-first contracts; `STEP-026`–`STEP-039` deliver provider onboarding, policy ratification, regional recurring adapters, and retirement of legacy Orders v2 code.
- **Security and operational implications:** Shared entitlement and usage-metering checks enforce plan access server-side (`INV-13`, `P-05`, `P-06`); pillars never embed provider-specific billing logic.
- **Status:** Accepted — owner approved 2026-12-21.
- **Revisit when:** Owner explicitly authorizes a change to the three-plan subscription-only commercial model.

---

## ADR-029 International recurring-payment provider disposition and conditional replacement of PayPal Subscriptions — Accepted

- **Context:**
  - `ADR-027` (`Proposed`) and `STEP-031` originally assumed **PayPal Subscriptions** (`/v1/catalogs/products`, `/v1/billing/plans`, `/v1/billing/subscriptions`) for international non-INR recurring billing, gated on `STEP-026` / `OQ-018` external approval.
  - Revalidation on `2026-12-29` against PayPal's documentation (`https://developer.paypal.com/platforms/subscriptions/integrate/` vs. direct merchant `https://developer.paypal.com/docs/subscriptions/integrate/`) and Indian merchant underwriting practices confirms:
    1. `platforms/subscriptions/integrate/` documents a **partner/multiparty** flow restricted to **select partners only** requiring a **Build Notation (BN) code** and `PayPal-Auth-Assertion` headers. While direct first-party merchant Subscriptions (`/v1/billing/subscriptions`) do not technically require a BN code, PayPal India Business (Individual / Sole Proprietor) accounts face strict underwriting, FEMA/RBI Purpose Code requirements, and high rejection/restriction rates for recurring/Reference Transaction capabilities without established volume.
    2. **INR is unsupported** in PayPal Subscriptions, and PayPal India cannot process domestic Indian payments.
    3. **Sandbox access** via the PayPal Developer Portal is separately obtainable from live production approval and does **not** prove production Subscriptions eligibility.
  - Meanwhile, Nimphy has already implemented `SubscriptionProviderPort` (`packages/payments/src/subscriptions/provider-port.ts`), `009_subscription_persistence_expansion.sql` (`recurring_payments`, `settlement_records`, `webhook_events`), and `CashfreeUpiAutoPaySandboxAdapter` (`apps/web/lib/payments/cashfree/`) for domestic India UPI AutoPay (`STEP-030` / `STEP-033`).
  - Market evaluation of international alternatives on `2026-12-29` also established that **Lemon Squeezy** closed new merchant sign-ups on `2026-11-16` and is shutting down on `2027-03-31` (with Stripe Managed Payments excluding India), disqualifying Lemon Squeezy.
  - On `2026-12-29`, the owner issued an explicit strategic decision: **Direct PSP first, Paddle Merchant of Record fallback**, with a defined five-tier evaluation priority.
- **Problem:**
  - Replace the PayPal-first assumption in `STEP-031` with an explicit, owner-ratified strategic direction and evaluation sequence without committing to an unapproved provider or authorizing premature adapter code, while keeping all commercial, underwriting, and tax uncertainties explicit.
- **Options considered:**
  - **Option A (PayPal Subscriptions):** Familiar global wallet brand and digital FIRA issuance, but high underwriting uncertainty for an India-based Individual/Sole Proprietor SaaS, no INR, and blocked until written PayPal India production approval is obtained.
  - **Option B (Cashfree International Card Subscriptions):** Reuses Nimphy's existing Cashfree adapter family (`apps/web/lib/payments/cashfree/`) and settles in INR with e-FIRS (~2.95%–2.99% + 18% GST + FX), but requires written confirmation distinguishing Subscriptions Card SI from IPG/Pay Native (140+ currencies), multi-currency billing support in `/pg/plans`, and Amex/3DS recurring restrictions.
  - **Option C (Razorpay International Card Subscriptions):** Explicitly documents recurring international cards (Visa/Mastercard/Amex, 100+ currencies, INR settlement, ~3% + 18% GST + FX) and fits `SubscriptionProviderPort` cleanly, but requires separate Razorpay onboarding/KYC/live website review and explicit International + recurring card activation. Also leaves Nimphy as Seller of Record for foreign VAT/GST.
  - **Option D (Paddle Billing — MoR):** Accepts Indian Individual/Sole Proprietor SaaS without foreign incorporation, acts as Seller of Record (handling global VAT/GST/sales tax and chargebacks), and provides sandbox + `Paddle-Signature` webhooks. However, fees are higher (`5% + $0.50` + FX), payouts are monthly ($100 minimum) in USD/EUR/GBP via SWIFT/Payoneer rather than direct INR bank settlement, and MoR tax-exclusive/inclusive pricing + net payouts require `settlement_records` and `PlanCatalog` alignment.
- **Decision (Owner-Approved Strategic Direction & Evaluation Sequence — `2026-12-29`):**
  1. **Adopt "Direct PSP first, Paddle Merchant of Record fallback"** as Nimphy's international recurring-payment strategy, replacing the original PayPal-first `STEP-031` implementation path.
  2. **Follow the owner-ratified provider evaluation priority:**
     1. **Cashfree International** — first evaluation priority (not a confirmed final selection).
     2. **Razorpay International** — investigate in parallel.
     3. **Paddle Billing (MoR)** — designated fallback if direct PSPs decline or are commercially unsuitable.
     4. **PayPal Subscriptions** — optional future provider only if written production approval is obtained.
     5. **Lemon Squeezy** — permanently disqualified (`2026-11-16` sign-up closure, `2027-03-31` shutdown, Stripe Managed Payments excludes India).
  3. **Explicit Governance & Non-Authorization Constraints:**
     - **No international provider has yet received merchant-specific approval.**
     - **Cashfree is the first evaluation priority, not a confirmed final selection.**
     - **Razorpay evaluation proceeds in parallel** with Cashfree.
     - **Paddle is the designated MoR fallback**, not the primary path unless direct PSPs decline or are commercially unsuitable.
     - **PayPal remains an optional future possibility** subject to explicit written production approval from PayPal India.
     - **No provider adapter implementation is authorized solely by this strategic decision.** `STEP-031` must not be marked implementation-complete until written provider confirmation and commercial/compliance gate closure are recorded under `OQ-018`.
  4. **Preserve `SubscriptionProviderPort` boundary:** Whichever provider is approved in `OQ-018` will be implemented as a pure adapter behind `SubscriptionProviderPort` (`packages/payments/src/subscriptions/provider-port.ts`) without leaking provider SDK types into `@nimphy/domain` or product pillars.
- **Rationale:**
  - Aligns commercial strategy with lower-MDR, INR-settling Direct PSP rails first (starting with Cashfree to leverage `STEP-030` / `STEP-033` infrastructure while co-evaluating Razorpay in parallel), while preserving a concrete MoR fallback (Paddle Billing) if direct PSP underwriting or foreign tax compliance proves unsuitable.
  - Separates published API capability from merchant-specific production approval (`P-07` honest uncertainty) and prevents building unapproved adapter code.
  - Preserves `P-10` (reversibility) by keeping `SubscriptionProviderPort` and `009_subscription_persistence_expansion.sql` provider-agnostic.
- **Consequences:**
  - **Architectural implications:**
    - *If Cashfree or Razorpay International Card Subscriptions is confirmed and selected:* Fits existing `SubscriptionProviderPort`, `recurring_payments`, `settlement_records` (INR settlement + FX snapshot), and `webhook_events` (`provider_key` scoped) with minimal schema changes; requires handling 3DS/soft-decline retry states on international cards.
    - *If Paddle Billing (MoR) fallback is triggered:* Requires modeling MoR tax-exclusive vs. tax-inclusive customer totals, `adjustment.*` webhooks for refunds/chargebacks, and USD/EUR/GBP payout reconciliation in `settlement_records` (distinct from per-transaction INR settlement).
  - **Commercial, compliance & underwriting uncertainties (kept explicit and unresolved):**
    - No merchant-specific production approval exists yet for Cashfree International, Razorpay International, Paddle Billing, or PayPal Subscriptions.
    - Distinction between Cashfree Subscriptions Card SI (`/pg/plans` + `/pg/subscriptions`) and Cashfree IPG/Pay Native (`140+` currencies) remains unverified in writing.
    - Supported billing currencies, INR settlement mechanics, contracted MDR, and FX conversion spreads remain unconfirmed in writing for both Cashfree and Razorpay.
    - Individual / Sole Proprietor SaaS underwriting eligibility remains unconfirmed in writing for Cashfree International, Razorpay International, and Paddle.
    - Foreign VAT/GST/sales-tax nexus obligations (if Direct PSP is used), Indian GST export LUT, FIRC/e-FIRS workflow, and RBI Purpose Code assignment remain open (`OQ-009`, `OQ-018`).
    - Paddle payout availability, thresholds, billing currencies, fees, FX, and Seller-of-Record tax responsibilities remain to be confirmed in writing if fallback is evaluated.
  - **Remaining gates required before `STEP-031` adapter implementation (`OQ-018`):**
    1. Written Cashfree International confirmation (Card SI via Subscriptions API, billing currencies, INR settlement, Individual/Sole Prop SaaS approval, fees/FX, production activation).
    2. Written Razorpay International confirmation (recurring-card subscriptions, billing currencies, Individual/Sole Prop SaaS approval, recurring-card activation, settlement/fees/FX).
    3. Cashfree/Razorpay supported billing currencies confirmed.
    4. Subscription Card SI versus ordinary international gateway (IPG) distinctions confirmed.
    5. Indian merchant eligibility (Individual / Sole Proprietor SaaS) confirmed.
    6. Settlement and FX terms confirmed.
    7. Pricing and fees confirmed.
    8. GST, LUT, and foreign tax treatment confirmed (`OQ-009`).
    9. Paddle eligibility and payout confirmation obtained (for MoR fallback readiness).
- **Security and operational implications:**
  - Sandbox credentials must never be treated as proof of production approval.
  - All international webhook endpoints (`/api/v1/webhooks/*`) must enforce raw-body cryptographic signature verification (`x-webhook-signature`, `X-Razorpay-Signature`, `Paddle-Signature`, or PayPal `/v1/notifications/verify-webhook-signature`) and persist-then-process idempotency (`ADR-019` / `009_subscription_persistence_expansion.sql`).
- **Status:** **Accepted** — owner approved `2026-12-29` for the **strategic direction ("Direct PSP first, Paddle Merchant of Record fallback") and evaluation sequence** only. No provider has merchant-specific production approval yet, and **no provider adapter implementation is authorized** until written confirmations and `OQ-018` gates are resolved.
- **Revisit when:** Written production approval is obtained for Cashfree International or Razorpay International, direct PSPs decline/prove unsuitable and Paddle MoR fallback is triggered, or PayPal India issues written production Subscriptions approval.

---

## ADR-030 Universal Global Publishing Economics Rules Engine (Rule Pack v2 & Pure BigInt/Rational Waterfall) — Accepted
- **Context:** Nimphy's `CALCULATE` pillar (`@nimphy/calc-engine` `v0.2.0`, `@nimphy/rules` `v1`) was built around a simplified single-retailer `(marketplace, format, currency)` model with integer print/delivery costs and a linear `royaltyRate * listPrice - cost` formula. Real-world global publishing spans direct retailers, POD/wholesale networks, distribution aggregators, audiobooks, subscription pools, and library lending across global territories and ISO 4217 currencies (`0`, `2`, and `3` decimal places).
- **Problem:** How to support universal global publishing economics without hardcoding platform-specific branches in `@nimphy/calc-engine`, breaking historical `v1` replay, introducing arbitrary code execution, or conflating user assumptions with binding contracts.
- **Alternatives:** (a) Patch `RulePackContent` v1 in place with optional fields; (b) Hardcode per-platform TypeScript adapters in `@nimphy/calc-engine`; (c) Introduce versioned **Rule Pack v2** using strongly typed discriminated-union formula families evaluated by a bounded, pure BigInt/rational waterfall engine (`@nimphy/calc-engine` `v0.3.0`), while preserving `v1` (`v0.2.0`) historical execution untouched.
- **Decision:** Adopt **(c)** as detailed in [adr-030-decision-brief.md](../adr-030-decision-brief.md) and [step-044-global-publishing-rules-blueprint.md](../step-044-global-publishing-rules-blueprint.md):
  1. **Typed Discriminated-Union Formula DSL:** Zero `eval`, zero dynamic JS, zero expression strings in Rule Pack JSON. Independent formula families (`direct_retail_rate`, `direct_print_royalty`, `wholesale_publisher_compensation`, `net_profit_split`, `aggregator_pass_through`, `pool_consumption_share`, `library_lending`; `flat`, `linear`, `piecewise_brackets`, `quote_required`) with configuration-level coverage status (`discovered`, `source_verified`, `model_validated`, `production_supported`, `pending_verification`, `unsupported_awaiting_evidence`).
  2. **Financial Waterfall & FX Invariants:** Every individual waterfall stage reconciles in a single currency (`Money.assertSameCurrency`). Cross-currency movement occurs strictly through an explicit `FxConversionStep` using an immutable `FxRateSnapshot` (exact rational math, preserving rate, source, effective timestamp, currency exponents, rounding mode, and conversion result in `CalculationExecutionManifest`). Deductions are non-negative magnitudes subtracted from stage input (`stageInput - stageDeductions - fxAdjustment - roundingResidual === stageOutput`), with `roundingResidual = exactRational - roundedMinorUnits` recorded per rounding boundary. Single selected `DistributionRoute` per sale prevents double-counting.
  3. **Separated Currencies & ISO 4217 Precision:** Separate `PublishingCurrencyCode`, `CalculationCurrencyCode`, and `PaymentCurrencyCode` concepts; support `0`, `2`, and `3` ISO 4217 minor-unit exponents without hardcoding `100`.
  4. **Contractual Authority vs. User Assumptions:** Binding precedence is strictly `ContractualAmendment` (must reference the exact `agreementId` it amends, carry its own effective period and configuration scope, and never act as a global override) > `ContractualAgreement` > `RulePack`. Overlapping agreements or overlapping amendments for the same scope fail closed with deterministic conflict rejection. `CaseRevision` inputs (`assumption` / `user_input`) never supersede binding contractual terms.
  5. **Bounded Deterministic Evaluation:** Enforce pre-evaluation structural/DAG limits (formula depth `<= 4`, AST nodes `<= 64`, route hops `<= 4`, brackets/tiers `<= 16`, decimal length `<= 50`) and runtime rational/fan-out limits (reduced bit length `<= 256`, unreduced pre-norm `<= 512`, unit ops `<= 256`, request ops `<= 16,384`, scenarios `<= 32`, routes `<= 16` where every rational arithmetic/comparison/rounding/FX operation counts as 1 op).
  6. **Strict Historical Replay:** `v1` Rule Packs continue executing through `v0.2.0` (`v1-legacy`); `v2` dispatches to `v0.3.0` (`v2-rational-1.0`) with full `CalculationExecutionManifest` traceability.
  7. **Tax & Pool Boundaries:** Tax/withholding logic remains separately governed under `OQ-009`; pool/lending estimates are explicitly marked `valueKind: 'estimated'` (`provenance: 'estimate'`).
- **Rationale:** Upholds `P-01` (deterministic core), `P-03` (traceability), `P-04` (immutability), `P-07` (honest uncertainty), `P-09` (testability), and `P-10` (reversibility) without coupling `@nimphy/calc-engine` to I/O or specific retailers.
- **Consequences:** Enables gradual, evidence-grounded onboarding of Wave 1 candidates (`Amazon KDP`, `IngramSpark`, `Draft2Digital`, `Apple Books`, `Kobo Writing Life`) and Wave 2 discovery candidates (`Google Play Books`, `Barnes & Noble Press`, `Lulu`, `PublishDrive`, `StreetLib`, `ACX / Findaway Voices`) at configuration granularity without engine rewrites. Requires Phase A–D execution under `STEP-044`.
- **Security and operational implications:** Eliminates expression-injection and unbounded-BigInt DoS vectors; enforces `TEST_*` production quarantine, `ADR-026` least-privilege publishing, and `P-06` `userId` isolation for contractual agreements/amendments.
- **Status:** **Accepted** — owner approved `2026-12-31` alongside `OQ-005`, `OQ-006`, and authorization for `STEP-044` Phase A.
- **Revisit when:** Phase C empirical workload benchmarking requires adjusting resource-limit constants, or `OQ-009` introduces statutory tax calculation requirements.
