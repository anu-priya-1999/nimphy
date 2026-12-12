# STEP-022B Implementation Record: Dossier Assembly, Immutable Snapshots & Free Preview

- **Step:** STEP-022B
- **Status:** Implemented & Verified (2026-12-11)
- **Packages / Apps Touched:** `@nimphy/persistence` (`migrations/005_dossiers.sql`, `src/dossiers/`), `@nimphy/documents` (`src/dossier/`, `src/markdown/`, `src/preview/`), `@nimphy/web` (`lib/dossiers/`, `app/api/v1/runs/[runId]/dossier/preview/`, `app/cases/[id]/runs/[runId]/dossier/`, `components/domain/dossier-preview-view.tsx`)
- **Open ADRs Preserved:** `ADR-012` (PDF rendering), `ADR-013` (object storage), `ADR-017` (AI provider/model), `ADR-018` / `OQ-007` (entitlement scope & refund policy)

---

## 1. Architectural Rationale

STEP-022B bridges STEP-022A's pure document assembly/hashing foundation (`@nimphy/documents`) with PostgreSQL persistence, an authenticated API (`EP-013`), and a server-rendered preview UI while preserving Nimphy's core architectural invariants:

1. **Metadata-Only Snapshot Persistence (No Premature Blob Storage):** Because `ADR-013` (object storage) and `ADR-012` (PDF rendering) remain open, `public.dossiers` records only versioned snapshot metadata and the canonical SHA-256 `content_hash`, with `storage_key = null`. Because `assembleAndRenderDossierMarkdown` is pure and deterministic over immutable `calculation_runs`, `case_revisions`, `rule_packs`, and `evidence_items` inputs, Markdown can be regenerated bit-for-bit on demand without storing duplicate text blobs or introducing an unapproved storage dependency.
2. **Server-Side Data Minimization (OQ-004):** Free-preview filtering happens in a dedicated pure projection (`projectDossierFreePreview`) inside `@nimphy/documents` and is invoked on the server before any response leaves `EP-013` or the SSR page. Neither the API response nor the Next.js Server Component props ever include rendered Markdown, `low`/`high` scenarios, sensitivity drivers, calculation traces, full evidence items, or AI memo content.
3. **Deterministic Non-AI Preview Path:** Preview generation passes `memo: null` into `assembleDossier` and never loads `PgMemoRepository` or invokes `@nimphy/ai`. This keeps `GET /api/v1/runs/{runId}/dossier/preview` fast, zero-cost, and decoupled from `ADR-017` AI availability.

---

## 2. Database Schema, Immutability Triggers, Grants & Purge Lifecycle

Implemented in `packages/persistence/migrations/005_dossiers.sql`:

- **Table `public.dossiers`:**
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `run_id uuid NOT NULL REFERENCES public.calculation_runs(id) ON DELETE CASCADE`
  - `memo_id uuid REFERENCES public.memos(id) ON DELETE SET NULL`
  - `version int NOT NULL CHECK (version >= 1)`
  - `format text NOT NULL CHECK (format IN ('markdown', 'pdf'))`
  - `content_hash text NOT NULL CHECK (char_length(trim(content_hash)) > 0)`
  - `storage_key text` (nullable; currently `null`)
  - `created_at timestamptz NOT NULL DEFAULT now()`
  - `UNIQUE (run_id, format, version)`
  - Index `dossiers_run_format_version_idx ON public.dossiers (run_id, format, version DESC)` supports O(1)-ish latest-version lookup per `(run_id, format)`.
- **Immutability Trigger (`nimphy_enforce_dossier_immutability()`):**
  - `BEFORE UPDATE OR DELETE ON public.dossiers FOR EACH ROW`
  - `UPDATE` unconditionally raises `ERRCODE 'P0001'` (`dossiers rows are immutable and cannot be updated`).
  - `DELETE` checks `current_setting('nimphy.allow_purge', true) IS DISTINCT FROM 'on'`. Using `IS DISTINCT FROM 'on'` fails closed when the GUC is unset (`NULL`), empty, or `'off'`.
  - Function execution is restricted via `REVOKE ALL ON FUNCTION public.nimphy_enforce_dossier_immutability() FROM PUBLIC` and `SET search_path = public, pg_temp`.
- **Least-Privilege Roles & Cascade Purge:**
  - `nimphy_app` receives `SELECT, INSERT` only; `UPDATE, DELETE` are explicitly revoked.
  - `nimphy_purge` has `INSERT, UPDATE, DELETE` revoked directly on `public.dossiers`. When `purgePendingBusinessCase` deletes a `pending_deletion` `business_cases` row inside a transaction with `SET LOCAL nimphy.allow_purge = 'on'`, PostgreSQL cascades `business_cases -> case_revisions -> calculation_runs -> dossiers` (`ON DELETE CASCADE`), and the trigger permits the cascaded delete because `nimphy.allow_purge` is `'on'`.

---

## 3. PostgreSQL Advisory Locks & OQ-003 Version Allocation

Implemented in `packages/persistence/src/dossiers/dossier-repository.ts` (`PgDossierRepository`):

- **Why `MAX(version) + 1` Alone Is Unsafe:** Under PostgreSQL's default `READ COMMITTED` isolation, two concurrent transactions reading `MAX(version)` for the same `(run_id, format)` both see `N` (or `0`), both compute `N + 1`, and one fails with a `UNIQUE (run_id, format, version)` violation (`23505`).
- **Advisory-Lock Serialization:** Both `createDossierSnapshot` and `createOrReuseDossierSnapshotForUser` run inside `withTransaction` (when constructed with `DatabasePool`) and acquire:
  ```sql
  SELECT pg_advisory_xact_lock(hashtextextended($1, 0))
  ```
  where `$1` is `dossier:${runId}:${format}`.
- **Why Transaction-Scoped (`_xact_lock`) & `hashtextextended`:**
  - `pg_advisory_xact_lock` automatically releases on `COMMIT` or `ROLLBACK`, avoiding leaked session locks across pooled connections.
  - `hashtextextended(text, 0)` maps the composite `(runId, format)` string to a 64-bit `bigint` key, avoiding 32-bit hash collisions and serializing only writers targeting the same `(runId, format)` pair rather than locking the whole table.
  - `UNIQUE (run_id, format, version)` remains the final database-level invariant.

---

## 4. Repository Interfaces & Ownership-Scoped Queries

`DossierRepository` (`packages/persistence/src/dossiers/types.ts`) separates internal/system creation from user-facing queries:

- `createDossierSnapshot(input)`: Allocates `COALESCE(MAX(version), 0) + 1` under the advisory lock and inserts a new row.
- `createOrReuseDossierSnapshotForUser(input)`: Acquires the advisory lock, verifies ownership via:
  ```sql
  FROM public.calculation_runs cr
  INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
  INNER JOIN public.business_cases bc ON bc.id = rev.case_id
  WHERE cr.id = $1
    AND bc.user_id = $2
    AND bc.status <> 'pending_deletion'
  ```
  If no row matches, it returns `null` (preventing unauthorized snapshot creation or probing). Otherwise, it reads the latest row for `(run_id, format)` (`ORDER BY d.version DESC LIMIT 1`).
- **Snapshot Reuse vs. New Version:**
  - Reuse (`created: false`) occurs **only** when the latest row exists **and** all three identity-affecting fields match: `latestRow.content_hash === input.contentHash`, `latestRow.memo_id === requestedMemoId`, and `latestRow.storage_key === requestedStorageKey`.
  - Otherwise, it allocates `latestRow ? Number(latestRow.version) + 1 : 1` and inserts a new immutable row (`created: true`). Prior versions remain untouched.
- `getDossierByIdForUser`, `listDossiersForRunForUser`, and `getLatestDossierForRunForUser` all enforce the same `bc.user_id = $2 AND bc.status <> 'pending_deletion'` join filter.

---

## 5. Deterministic Dossier Assembly (`memo: null`) & Pure Free-Preview Projection

### 5.1 `@nimphy/documents` Extension for `memo: null`

- `DossierAssemblyInput.memo` and `DossierDocument.memo` (`packages/documents/src/dossier/types.ts`) were widened to `DossierMemoSnapshotInput | null` and `DossierMemoSnapshot | null`.
- `assembleDossier` (`packages/documents/src/dossier/assemble-dossier.ts`) skips memo `runId`/`revisionId`/`validationStatus` checks when `input.memo === null` and freezes `memo: null` on the returned `DossierDocument`.
- `renderDossierMarkdown` (`packages/documents/src/markdown/render-markdown.ts`) validates `dossier.memo` only when `dossier.memo !== null`; when `null`, Section 2 renders a deterministic non-AI summary line and omits memo-specific `Missing-Evidence Notes`.

### 5.2 `projectDossierFreePreview` (`packages/documents/src/preview/project-preview.ts`)

- Validates that `dossier` is a non-array object containing `identity`, `businessCase`, `ruleRef`, `scenarios.base`, and a `disclaimer` including `SCENARIO_DISCLAIMER_TEXT` (throwing `DossierAssemblyIncompleteError` or `DossierAssemblyInconsistentError` otherwise).
- Clones only the allowed fields into deeply frozen objects:
  - `identity` (case/revision/run/rulePack metadata)
  - `executiveSummary` (`source: 'deterministic_non_ai'`, constructed deterministically from `businessCase.title`, `ruleRef`, `asOf`, `base` metrics, and `breakEven`)
  - `headlineMetrics` (`baseUnits`, `baseListPrice`, `baseRevenue`, `baseNetContribution`)
  - `breakEven` (preserves `unitContribution: null` with `unitContributionDisplay: 'Unavailable'` when break-even is unreachable or unit contribution is null)
  - `missingEvidenceWarnings` (`count`, `fields`, `hasWarnings`, `warningMessage`)
  - `disclaimers` (`isIllustrative: true`, `scenarioDisclaimer`, `previewNotice`)
  - `lockedSections` (`DOSSIER_LOCKED_SECTIONS`)
- **Structural Minimization:** Paid fields (`scenarios.low`, `scenarios.high`, `grossRoyalty`, `applicableCost`, `ordering`, `sensitivity`, `trace`, `evidenceItems`, `provenance`, `memo`) are never read onto `DossierFreePreview`, so even adversarial sensitivity drivers or evidence items cannot leak into the preview DTO.

---

## 6. Use Case, EP-013 API Handler & SSR UI Boundaries

### 6.1 Use Case (`apps/web/lib/dossiers/use-cases.ts`)

- `getDossierFreePreviewUseCase` fetches:
  1. `calcRepo.getRunByIdForUser({ runId, userId })`
  2. `caseRepo.getRevisionByIdForUser({ revisionId: runWithPack.run.revisionId, userId })`
  3. Checks `expectedCaseId` if provided (`revRow.revision.caseId !== expectedCaseId` -> `404 ERR-RES-001`)
  4. `caseRepo.getCaseWithLatestRevision({ caseId: revRow.revision.caseId, userId })`
- Any missing/non-owned/`pending_deletion` check throws `ApiProblemError('ERR-RES-001', 'Calculation run not found')` to prevent IDOR enumeration.
- `buildDossierAssemblyInputFromRun` maps persisted JSONB `results` and `scenarioParams` into `DossierAssemblyInput` with `memo: null`, preserving `rec.unitContributionMinor === null` as `unitContribution: null` and computing `missingEvidence` via `computeMissingEvidenceFields`.
- Calls `assembleAndRenderDossierMarkdown(assemblyInput)`, persists/reuses the snapshot via `dossierRepo.createOrReuseDossierSnapshotForUser`, projects `projectDossierFreePreview(assembled.dossier)`, and returns `{ snapshot, preview }`.

### 6.2 EP-013 Handler (`apps/web/lib/dossiers/handlers.ts`, `apps/web/app/api/v1/runs/[runId]/dossier/preview/route.ts`)

- `GET /api/v1/runs/{runId}/dossier/preview` (`dynamic = 'force-dynamic'`) delegates to `handleGetDossierPreview`, which wraps execution in `executeAuthenticatedRequest`:
  - Unauthenticated -> `401 ERR-AUTH-001`
  - Invalid `runId` -> `parseRunIdParam` validation error (`400`)
  - Non-owned / missing / `pending_deletion` -> `404 ERR-RES-001`
  - Success -> `200` JSON `{ snapshot, preview }` with `x-correlation-id`

### 6.3 Server-Rendered Preview UI (`apps/web/app/cases/[id]/runs/[runId]/dossier/page.tsx`, `apps/web/components/domain/dossier-preview-view.tsx`)

- The Server Component calls `requirePageUser`, parses `caseId` and `runId` (`notFound()` on malformed IDs), and calls `getDossierFreePreviewUseCase` with `expectedCaseId: caseId` (`notFound()` on `ERR-RES-001`).
- `DossierPreviewView` is a pure presentational component receiving only `{ snapshot, preview }`. It renders `DisclaimerBanner`, `Free Deterministic Preview Scope` callout, `Deterministic (Non-AI)` executive summary, base-scenario headline metrics, break-even summary (`Unavailable` when `unitContribution === null`), missing-evidence callout, and `lockedSections` cards—with zero client-side arithmetic and no unapproved upgrade/payment links.

---

## 7. Testing Strategy & Trade-Offs

- **Unit & Security Tests (`packages/documents/src/preview/project-preview.test.ts`):** Verify deterministic deeply frozen output, `memo: null` assembly/rendering, structural exclusion of all paid fields even with adversarial sensitivity inputs, `unitContribution: null` -> `'Unavailable'`, and fail-closed validation on missing `SCENARIO_DISCLAIMER_TEXT`.
- **Database Integration Tests (`tests/db/step-022b-dossiers.db.test.ts`):** Run against an isolated PostgreSQL database with all migrations applied; verify immutable `UPDATE`/`DELETE` rejection (both default role and `nimphy_app`), `CHECK`/`UNIQUE` constraints, non-owner and `pending_deletion` isolation, `nimphy_purge` cascade deletion, 6-way concurrent `createOrReuseDossierSnapshotForUser` deduplicating to 1 row (`version = 1`), hash-change creating `version = 2`, and 5-way concurrent `createDossierSnapshot` allocating versions `3..7`.
- **Use-Case & API Handler Tests (`apps/web/lib/dossiers/dossiers.test.ts`):** Verify `401 ERR-AUTH-001`, `404 ERR-RES-001` (non-owned, missing, `pending_deletion`), `200` DTO shape, repeat-GET snapshot reuse, hash-change version increment, and `unitContribution: null` -> `'Unavailable'`.
- **UI Component Tests (`apps/web/components/domain/dossier-preview-view.test.tsx`):** Verify rendering of disclaimers, preview sections, locked-section explanations, and `Unavailable` display.
- **Key Trade-Offs:**
  - _Regenerating Markdown vs. storing Markdown text:_ Keeps `public.dossiers` small and avoids premature `ADR-013` coupling, at the cost of re-running pure assembly/rendering when a full export is later requested (acceptable because assembly is pure, deterministic, and sub-millisecond for single-run data).
  - _GET creating/reusing a snapshot:_ Makes `GET /api/v1/runs/{runId}/dossier/preview` idempotent at the domain level (repeat GETs with unchanged inputs reuse the same snapshot row via `createOrReuseDossierSnapshotForUser`), though the first GET for a run performs a database `INSERT`.
