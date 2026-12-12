# STEP-022B — Dossier Assembly, Immutable Snapshots & Free Preview

- **Step:** STEP-022B (Dossier Assembly, Immutable Snapshots & Free Preview)
- **Status:** Implemented & Verified (2026-12-11)
- **Prerequisites:** STEP-022A (`@nimphy/documents` pure dossier assembly, Markdown rendering, and canonical content hashing) and STEP-021 prerequisites (Migration 004 `memos` / `ai_invocations`, `PgMemoRepository`, `EP-011`/`EP-012`).
- **Authoritative References:** `docs/DESIGN.md` (§28), `docs/architecture/07-api-architecture.md` (`EP-013`), `packages/persistence/migrations/005_dossiers.sql`.

---

## 1. Objective & Scope

Implement the persistence, use-case orchestration, API (`EP-013`), and server-rendered preview UI for deterministic, immutable, versioned calculation dossiers (`OQ-003`) with server-side OQ-004 free-preview data minimization (`DossierFreePreview`), building directly on `@nimphy/documents` from STEP-022A.

**Important storage boundary:** The current implementation stores **version metadata and canonical SHA-256 `content_hash` only**, with `storage_key = null` and `memo_id = null` for deterministic previews. Rendered Markdown bodies are **not** persisted in PostgreSQL or object storage; instead, Markdown is regenerated deterministically from immutable run/revision/evidence inputs via `assembleAndRenderDossierMarkdown`.

---

## 2. Authorized Deliverables

### 2.1 Reuse & Extension of `@nimphy/documents` (STEP-022A Foundation)

1. **Optional `memo: null` Support (`assembleDossier`, `renderDossierMarkdown`):**
   - `DossierAssemblyInput.memo` and `DossierDocument.memo` accept `null` so deterministic, non-AI dossiers can be assembled, rendered, and hashed without loading or invoking memo/AI flows.
   - When `memo === null`, Markdown Section 2 renders a deterministic non-AI summary line (`No AI memo attached...`), and `Missing-Evidence Notes` from the memo are omitted.
2. **Pure OQ-004 Free-Preview Projection (`packages/documents/src/preview/`):**
   - `projectDossierFreePreview(dossier: DossierDocument): DossierFreePreview` returns a deeply frozen DTO (`previewSchemaVersion = '1.0.0'`) containing only:
     - `identity` (case, revision, run, rule pack, marketplace, format, currency, `asOf`, `engineVersion`)
     - `executiveSummary` (`source: 'deterministic_non_ai'`, non-AI `headline` and `summaryText`)
     - `headlineMetrics` (`baseUnits`, `baseListPrice`, `baseRevenue`, `baseNetContribution`)
     - `breakEven` (high-level reachability, `fixedCost`, `units`/`revenue` when reachable, `unreachableReason` when unreachable, and `unitContribution` preserving `null` with `unitContributionDisplay: 'Unavailable'`)
     - `missingEvidenceWarnings` (`count`, `fields`, `hasWarnings`, `warningMessage`)
     - `disclaimers` (`isIllustrative: true`, `scenarioDisclaimer` enforcing `SCENARIO_DISCLAIMER_TEXT`, `previewNotice` using `DOSSIER_PREVIEW_NOTICE_TEXT`)
     - `lockedSections` (`DOSSIER_LOCKED_SECTIONS`: static metadata for `detailed_scenarios`, `sensitivity_analysis`, `calculation_trace`, `full_evidence`, `ai_memo`)
   - **Structural OQ-004 Exclusions:** Detailed scenario tables (`low`/`high`, `grossRoyalty`, `applicableCost`, `ordering`), sensitivity analysis, calculation trace, full evidence items/provenance, and memo/AI content are never copied onto `DossierFreePreview`.

### 2.2 Migration 005 & Immutable Dossier Persistence (`packages/persistence`)

1. **Schema (`packages/persistence/migrations/005_dossiers.sql`):**
   - `public.dossiers`: `id` (`uuid` PK), `run_id` (`uuid NOT NULL REFERENCES public.calculation_runs(id) ON DELETE CASCADE`), `memo_id` (`uuid NULL REFERENCES public.memos(id) ON DELETE SET NULL`), `version` (`int NOT NULL CHECK (version >= 1)`), `format` (`text NOT NULL CHECK (format IN ('markdown', 'pdf'))`), `content_hash` (`text NOT NULL CHECK (char_length(trim(content_hash)) > 0)`), `storage_key` (`text NULL`), `created_at` (`timestamptz NOT NULL DEFAULT now()`).
   - Uniqueness & indexing: `UNIQUE (run_id, format, version)` and `dossiers_run_format_version_idx ON public.dossiers (run_id, format, version DESC)`.
   - Immutability trigger: `nimphy_enforce_dossier_immutability()` (`BEFORE UPDATE OR DELETE ON public.dossiers`) rejects `UPDATE` unconditionally (`ERRCODE 'P0001'`) and rejects `DELETE` unless `current_setting('nimphy.allow_purge', true) IS NOT DISTINCT FROM 'on'` is false (i.e. `IS DISTINCT FROM 'on'` raises an exception).
   - Least-privilege grants: `nimphy_app` receives `SELECT, INSERT` only (`UPDATE, DELETE` revoked); `nimphy_purge` has `INSERT, UPDATE, DELETE` revoked on `public.dossiers` (purge executes via `purgePendingBusinessCase` cascading from `business_cases` with `nimphy.allow_purge = 'on'`).
2. **Repository & OQ-003 Concurrency-Safe Versioning (`packages/persistence/src/dossiers/`):**
   - `PgDossierRepository` implements `DossierRepository`:
     - `createDossierSnapshot`
     - `createOrReuseDossierSnapshotForUser`
     - `getDossierByIdForUser`
     - `listDossiersForRunForUser`
     - `getLatestDossierForRunForUser`
   - All `...ForUser` methods join `calculation_runs -> case_revisions -> business_cases` and filter by `bc.user_id = $2 AND bc.status <> 'pending_deletion'`.
   - `createDossierSnapshot` and `createOrReuseDossierSnapshotForUser` execute inside a transaction and acquire `pg_advisory_xact_lock(hashtextextended('dossier:' || runId || ':' || format, 0))` before reading the latest version / computing `MAX(version) + 1`, with `UNIQUE (run_id, format, version)` as the final database invariant.
   - `createOrReuseDossierSnapshotForUser` reuses the latest snapshot (`created: false`) only when `content_hash`, `memo_id`, and `storage_key` all match; otherwise it allocates `latest.version + 1` (or `1` if none exists) and inserts a new immutable row (`created: true`).

### 2.3 Use-Case Orchestration & EP-013 API (`apps/web/lib/dossiers/`, `apps/web/app/api/v1/runs/[runId]/dossier/preview/route.ts`)

1. **`getDossierFreePreviewUseCase`:**
   - Verifies run ownership via `calcRepo.getRunByIdForUser`, revision ownership via `caseRepo.getRevisionByIdForUser`, optional `expectedCaseId` match, and case ownership via `caseRepo.getCaseWithLatestRevision`; returns `404 ERR-RES-001` on any mismatch, missing resource, or `pending_deletion`.
   - Maps persisted run/revision/evidence into `DossierAssemblyInput` (`memo: null`, preserving `unitContributionMinor: null` as `unitContribution: null`).
   - Calls `assembleAndRenderDossierMarkdown(assemblyInput)` and `createOrReuseDossierSnapshotForUser({ runId, userId, memoId: null, format: 'markdown', contentHash: assembled.contentHash, storageKey: null })`.
   - Projects `projectDossierFreePreview(assembled.dossier)` and returns `{ snapshot, preview }`. Never loads or invokes memo/AI generation.
2. **EP-013 (`GET /api/v1/runs/{runId}/dossier/preview`):**
   - Uses `executeAuthenticatedRequest` (`401 ERR-AUTH-001` when unauthenticated), validates `runId` (`parseRunIdParam`), returns `200` with `{ snapshot, preview }` and `x-correlation-id` header, and never exposes rendered Markdown or paid fields.

### 2.4 Server-Rendered Preview UI (`apps/web/app/cases/[id]/runs/[runId]/dossier/page.tsx`, `apps/web/components/domain/dossier-preview-view.tsx`)

- Server component (`dynamic = 'force-dynamic'`) enforces `requirePageUser`, parses `caseId` and `runId` (`notFound()` on invalid IDs), calls `getDossierFreePreviewUseCase` with `expectedCaseId: caseId` (`notFound()` on `ERR-RES-001`), and passes only `{ snapshot, preview }` to `DossierPreviewView`.
- `DossierPreviewView` renders snapshot metadata badges, `DisclaimerBanner`, `Free Deterministic Preview Scope` callout, deterministic executive summary, base-scenario headline metrics, break-even summary (`Unavailable` when `unitContribution === null`), missing-evidence warnings, and `lockedSections` cards—with zero client-side financial arithmetic, no payment logic, and no invented upgrade links.

---

## 3. Explicit Non-Goals & Deferred ADRs

- **No Markdown or PDF blob storage:** `storage_key` remains `null`; object storage (`ADR-013`) and PDF rendering (`ADR-012`) remain **OPEN** and deferred.
- **No AI/memo integration in preview:** `memo_id` remains `null`; production AI provider selection (`ADR-017`) remains **OPEN** and deferred.
- **No payments, entitlements, or paid export:** `ADR-018` / `OQ-007` (entitlement scope & refund policy), `EP-019` paid export gating (STEP-028), and any future STEP-022C work are excluded.

---

## 4. Acceptance Criteria & Verification Commands

- Migration 005 applies cleanly and enforces `dossiers` immutability, constraints, least-privilege roles, cascade purge, and advisory-locked concurrent version allocation.
- `projectDossierFreePreview` structurally excludes all OQ-004 paid fields, preserves `unitContribution: null` as `'Unavailable'`, and enforces `SCENARIO_DISCLAIMER_TEXT`.
- `EP-013` and `/cases/[id]/runs/[runId]/dossier` enforce authentication, ownership isolation, `pending_deletion` hiding, and case-to-run membership.
- Verification commands:
  - `pnpm format:check`
  - `pnpm arch:check`
  - `pnpm vitest run packages/documents/src/preview/project-preview.test.ts apps/web/lib/dossiers/dossiers.test.ts apps/web/components/domain/dossier-preview-view.test.tsx`
  - `pnpm vitest run tests/db/step-022b-dossiers.db.test.ts tests/db/migration.db.test.ts tests/db/role-model.db.test.ts tests/db/schema.db.test.ts`
