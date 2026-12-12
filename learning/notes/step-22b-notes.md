# STEP-022B Engineering Notes: Dossier Snapshots & Free Preview

Quick-reference revision notes for STEP-022B (`OQ-003` immutable versioned dossiers, `OQ-004` free preview, `EP-013`).

---

## 1. Key Concepts & Definitions

- **Metadata-Only Snapshot (`public.dossiers`):** Persists `(id, run_id, memo_id, version, format, content_hash, storage_key, created_at)` without storing rendered Markdown text (`storage_key = null`). Markdown is regenerated deterministically on demand via `assembleAndRenderDossierMarkdown`.
- **`OQ-003` Versioning:** Append-only integer `version >= 1` scoped per `(run_id, format)`. Identical content reuses the latest snapshot (`created: false`); changed content allocates `version + 1` (`created: true`).
- **`OQ-004` Free Preview (`DossierFreePreview`):** Pure allowlist projection (`previewSchemaVersion = '1.0.0'`) exposing only deterministic non-AI `executiveSummary`, `base` `headlineMetrics`, high-level `breakEven`, `missingEvidenceWarnings`, `disclaimers`, and `lockedSections`.

---

## 2. Core SQL & TypeScript Patterns

### 2.1 Advisory-Locked Version Allocation (SQL)

```sql
SELECT pg_advisory_xact_lock(hashtextextended($1, 0));
-- $1 = 'dossier:' || runId || ':' || format
```

- Serializes concurrent writers for the same `(run_id, format)` within `withTransaction`.
- Automatically releases on `COMMIT` / `ROLLBACK`.
- Backed by `UNIQUE (run_id, format, version)`.

### 2.2 Fail-Closed Purge Trigger (SQL)

```sql
IF current_setting('nimphy.allow_purge', true) IS DISTINCT FROM 'on' THEN
  RAISE EXCEPTION 'dossiers rows can only be deleted via the authorized purge procedure'
    USING ERRCODE = 'P0001';
END IF;
```

- `IS DISTINCT FROM 'on'` treats `NULL` (unset GUC) as unauthorized.
- `nimphy_app`: `SELECT, INSERT` only; `nimphy_purge`: no direct `INSERT`/`UPDATE`/`DELETE` (deletes via `ON DELETE CASCADE` from `business_cases` with `SET LOCAL nimphy.allow_purge = 'on'`).

### 2.3 Ownership + `pending_deletion` Filter (SQL)

```sql
INNER JOIN public.calculation_runs cr ON cr.id = d.run_id
INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
INNER JOIN public.business_cases bc ON bc.id = rev.case_id
WHERE ... AND bc.user_id = $2 AND bc.status <> 'pending_deletion'
```

### 2.4 Nullability & Allowlist Projection (TypeScript)

- `assembleDossier` & `renderDossierMarkdown`: accept `memo: null` for deterministic non-AI runs.
- `buildDossierAssemblyInputFromRun`: maps `unitContributionMinor: null` -> `unitContribution: null`.
- `projectDossierFreePreview`: sets `unitContributionDisplay = unitContribution === null ? 'Unavailable' : unitContribution.formatted`; structurally omits `low`/`high` scenarios, `sensitivity`, `trace`, `evidenceItems`, `provenance`, and `memo`.

---

## 3. End-to-End Flow (`EP-013` / SSR Preview)

```text
GET /api/v1/runs/{runId}/dossier/preview   (or SSR /cases/[id]/runs/[runId]/dossier)
  │
  ├─► executeAuthenticatedRequest / requirePageUser  ──(unauth)──► 401 ERR-AUTH-001 / redirect
  ├─► parseRunIdParam (+ parseCaseId & expectedCaseId in SSR)
  └─► getDossierFreePreviewUseCase:
        1. calcRepo.getRunByIdForUser ──(missing/other/pending_deletion)──► 404 ERR-RES-001
        2. caseRepo.getRevisionByIdForUser (+ expectedCaseId check)
        3. caseRepo.getCaseWithLatestRevision
        4. buildDossierAssemblyInputFromRun(..., memo: null)
        5. assembleAndRenderDossierMarkdown(assemblyInput) -> { dossier, contentHash }
        6. dossierRepo.createOrReuseDossierSnapshotForUser(..., format: 'markdown', storageKey: null)
             └─ pg_advisory_xact_lock -> reuse latest if (contentHash, memoId, storageKey) match, else version + 1
        7. projectDossierFreePreview(assembled.dossier) -> DossierFreePreview (deeply frozen)
        8. Return 200 { snapshot, preview }  (SSR passes only { snapshot, preview } to DossierPreviewView)
```

---

## 4. Common Pitfalls & Failure Modes

1. **Using `<> 'on'` instead of `IS DISTINCT FROM 'on'`:** Unset `nimphy.allow_purge` evaluates `NULL <> 'on'` -> `NULL` (falsy), bypassing the delete guard.
2. **Omitting `pg_advisory_xact_lock` before `MAX(version) + 1`:** Concurrent first-time previews for the same `runId` collide on `UNIQUE (run_id, format, version)`.
3. **Reusing snapshot on `content_hash` alone:** Must also check `memo_id` and `storage_key` equality (`latestRow.memo_id === requestedMemoId && latestRow.storage_key === requestedStorageKey`).
4. **Coercing `unitContributionMinor: null` to `0`:** Breaks unreachable break-even semantics; must stay `null` in DTO and render `'Unavailable'` in UI.
5. **Forgetting `expectedCaseId` check in SSR:** Allows cross-case URL `/cases/{caseA}/runs/{runB}/dossier` when the user owns both.

---

## 5. Review Checklist

- [ ] Every `DossierRepository` user query joins `business_cases` and checks `bc.user_id = $userId AND bc.status <> 'pending_deletion'`.
- [ ] `createDossierSnapshot` and `createOrReuseDossierSnapshotForUser` acquire `pg_advisory_xact_lock(hashtextextended('dossier:' || runId || ':' || format, 0))`.
- [ ] `projectDossierFreePreview` validates `SCENARIO_DISCLAIMER_TEXT` and copies zero paid fields.
- [ ] `EP-013` and `DossierPreviewView` never invoke `@nimphy/ai`, never return rendered Markdown, and never perform client-side math.
- [ ] No Markdown body column or blob storage (`storage_key` stays `null`).

---

## 6. Limitations & Deferred Work

- **No stored Markdown/PDF artifacts:** `storage_key` is always `null`; `ADR-013` (object storage) and `ADR-012` (PDF rendering) remain **OPEN**.
- **No AI memo in preview:** `memo_id` is always `null`; `ADR-017` (production AI provider) remains **OPEN**.
- **No payments/entitlements/paid export:** `ADR-018` / `OQ-007` and `EP-019` (STEP-028) remain deferred.
