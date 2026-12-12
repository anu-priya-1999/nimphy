# STEP-022B Interview Preparation: Immutable Versioned Dossiers, Concurrency & Free Preview

Technically rigorous interview questions and model answers derived directly from Nimphy's STEP-022B implementation, organized by topic and difficulty.

---

## Topic 1: Immutable Records, Triggers & Least-Privilege Persistence

### Q1 (Foundational): Why does `public.dossiers` enforce immutability with both database role grants (`REVOKE UPDATE, DELETE`) and a `BEFORE UPDATE OR DELETE` trigger?

**Model Answer:**
Role grants (`REVOKE UPDATE, DELETE ON public.dossiers FROM nimphy_app`) restrict the application runtime role, while the `nimphy_enforce_dossier_immutability()` trigger enforces the invariant for _every_ database role—including migrations, admin sessions, and tests—except when `nimphy.allow_purge` is explicitly set to `'on'` during an authorized purge transaction. Combining both provides defense-in-depth: an accidental `UPDATE` from a privileged role or a misconfigured connection still fails closed with `ERRCODE 'P0001'`.

**Follow-up:** _Why does the trigger check `current_setting('nimphy.allow_purge', true) IS DISTINCT FROM 'on'` instead of `<> 'on'`?_  
**Answer:** When `nimphy.allow_purge` is unset, `current_setting(..., true)` returns `NULL`. In SQL, `NULL <> 'on'` evaluates to `NULL` (falsy in an `IF`), which would silently _allow_ the delete. `IS DISTINCT FROM 'on'` evaluates to `TRUE` for `NULL`, `''`, and `'off'`, ensuring fail-closed behavior.

### Q2 (Intermediate): How does `nimphy_purge` delete `dossiers` rows if `DELETE` on `public.dossiers` is revoked from `nimphy_purge`?

**Model Answer:**
`public.dossiers` has `run_id uuid NOT NULL REFERENCES public.calculation_runs(id) ON DELETE CASCADE`, and `calculation_runs` cascades from `case_revisions`, which cascades from `business_cases`. When `purgePendingBusinessCase` runs as `nimphy_purge` and deletes the parent `business_cases` row inside a transaction that sets `SET LOCAL nimphy.allow_purge = 'on'`, PostgreSQL executes the `ON DELETE CASCADE` under the table owner's referential integrity mechanism while the `BEFORE DELETE` trigger sees `nimphy.allow_purge = 'on'` and permits the cascaded row removal.

**Trade-off:** `nimphy_purge` cannot arbitrarily delete individual `dossiers` rows out of band; deletion is strictly coupled to the `pending_deletion` case purge lifecycle.

---

## Topic 2: Concurrency, Advisory Locks & `MAX(version) + 1`

### Q3 (Intermediate): What race condition occurs if two concurrent requests compute `COALESCE(MAX(version), 0) + 1` and insert into `dossiers` under `READ COMMITTED`?

**Model Answer:**
Under PostgreSQL's default `READ COMMITTED` isolation, each statement sees a snapshot of committed data as of the start of that statement. If Transaction A and Transaction B concurrently run `SELECT COALESCE(MAX(version), 0) + 1` for the same `(run_id, format)` before either commits, both read `0` (or `N`), both compute `1` (or `N + 1`), and both attempt `INSERT ... VALUES (..., 1)`. One succeeds and the other fails with a unique constraint violation (`23505`) on `UNIQUE (run_id, format, version)`.

### Q4 (Advanced): How does `PgDossierRepository` solve the `MAX(version) + 1` race without locking the entire `dossiers` table or using `SERIALIZABLE` retries?

**Model Answer:**
Inside `withTransaction`, `PgDossierRepository` acquires a transaction-scoped advisory lock keyed by `(runId, format)`:

```sql
SELECT pg_advisory_xact_lock(hashtextextended('dossier:' || runId || ':' || format, 0))
```

1. **Granularity:** Only concurrent writers for the _same_ `(runId, format)` block each other; writers for other runs or other formats proceed in parallel.
2. **Lifecycle safety:** `pg_advisory_xact_lock` automatically releases on `COMMIT` or `ROLLBACK`, so a crashed query or pooled connection never leaks a session lock.
3. **Why `hashtextextended(..., 0)`:** It produces a 64-bit `bigint` lock key (far lower collision risk than 32-bit `hashtext`).
4. **Defense-in-depth:** `UNIQUE (run_id, format, version)` remains on the table as the final structural invariant.

**Follow-up:** _What happens if a caller constructs `PgDossierRepository` with `createPgDossierRepositoryForTransaction(client)` (where `pool === null`)?_  
**Answer:** `runInTx` delegates directly to `fn(this.client)` without starting a nested transaction, assuming the caller already owns the outer transaction boundary so `pg_advisory_xact_lock` still scopes to that transaction.

---

## Topic 3: Content Addressing, Snapshot Reuse & Idempotent `GET`

### Q5 (Intermediate): Why does `createOrReuseDossierSnapshotForUser` compare `content_hash`, `memo_id`, and `storage_key` rather than only `content_hash`?

**Model Answer:**
Reusing the latest snapshot requires that all identity-relevant attributes match: `latestRow.content_hash === input.contentHash && latestRow.memo_id === requestedMemoId && latestRow.storage_key === requestedStorageKey`. Comparing `memo_id` and `storage_key` prevents falsely reusing a `memo_id = null` preview snapshot when a memo-backed snapshot is requested (or vice versa), or reusing a `storage_key = null` metadata-only row when a stored artifact key is attached—even if a test or future flow produces an identical hash.

### Q6 (Advanced): `GET /api/v1/runs/{runId}/dossier/preview` (`EP-013`) can insert a row into `public.dossiers` on the first request. Does that violate HTTP `GET` idempotency, and what are the trade-offs?

**Model Answer:**
At the domain and response level, `GET` is idempotent: repeating `GET /api/v1/runs/{runId}/dossier/preview` for an unchanged calculation run returns the exact same `{ snapshot, preview }` (same `dossierId`, `version`, `contentHash`, and `preview`) because `createOrReuseDossierSnapshotForUser` reuses the existing row (`created: false`) under the advisory lock.  
However, the _first_ `GET` has a side effect (inserting `version = 1`), which means:

- **Pros:** Clients and SSR pages can fetch a preview without a separate `POST /dossiers` step, and the snapshot metadata (`version`, `contentHash`) is immediately auditable.
- **Cons:** A `GET` route requires a read-write DB connection (`nimphy_app` `INSERT`) rather than a read-only replica, and crawlers/prefetchers hitting the URL would materialize `v1` metadata.

---

## Topic 4: OQ-004 Data Minimization, Authorization & SSR Security

### Q7 (Foundational): Why implement `projectDossierFreePreview` as a structural allowlist projection in `@nimphy/documents` instead of deleting fields from `DossierDocument` in the API handler?

**Model Answer:**
Allowlist projection (`DossierFreePreview`) constructs a brand-new, deeply frozen object containing _only_ the approved free-preview fields (`identity`, `executiveSummary`, `headlineMetrics`, `breakEven`, `missingEvidenceWarnings`, `disclaimers`, `lockedSections`). If a future developer adds a paid field to `DossierDocument`, a denylist (`delete doc.trace`) risks leaking it, whereas an allowlist projection structurally cannot emit any unapproved field—and TypeScript enforces the contract at compile time.

### Q8 (Intermediate): How do `EP-013` and `/cases/[id]/runs/[runId]/dossier` prevent IDOR and case-to-run mismatch attacks?

**Model Answer:**

1. **Authentication first:** `EP-013` wraps execution in `executeAuthenticatedRequest` (`401 ERR-AUTH-001`), and the SSR page calls `requirePageUser`.
2. **Ownership & `pending_deletion` filtering:** Both `calcRepo.getRunByIdForUser`, `caseRepo.getRevisionByIdForUser`, `caseRepo.getCaseWithLatestRevision`, and `dossierRepo.createOrReuseDossierSnapshotForUser` scope every query by `bc.user_id = $userId AND bc.status <> 'pending_deletion'`.
3. **Uniform `404`:** Missing runs, runs owned by another user, and runs under `pending_deletion` cases all map to `404 ERR-RES-001` (or `notFound()` in SSR), preventing existence enumeration.
4. **Cross-parameter binding in SSR:** The page `/cases/[id]/runs/[runId]/dossier` passes `expectedCaseId: caseId` to `getDossierFreePreviewUseCase`. Even if the user owns both Case A and Run B (which belongs to Case B), `revRow.revision.caseId !== expectedCaseId` triggers `ERR-RES-001` -> `notFound()`.

### Q9 (Intermediate): Why does `DossierPreviewView` receive `{ snapshot, preview }` from the Server Component instead of fetching `EP-013` from the client or receiving the full `DossierDocument`?

**Model Answer:**
Passing only `{ snapshot, preview }` from the Next.js Server Component ensures that paid data (`low`/`high` scenarios, sensitivity drivers, calculation trace, full evidence, rendered Markdown) is never serialized into the RSC payload sent to the browser. Inspecting network traffic or React hydration props reveals zero paid fields. Additionally, `DossierPreviewView` performs zero client-side financial arithmetic—preserving `unitContributionDisplay: 'Unavailable'` when `unitContribution === null`.

---

## Topic 5: Deterministic vs. AI Summaries & Testing

### Q10 (Foundational): Why does STEP-022B assemble the preview dossier with `memo: null` instead of calling `@nimphy/ai`?

**Model Answer:**
Per `OQ-004` and `ADR-017`, the free preview provides a deterministic, zero-cost, non-AI executive summary (`source: 'deterministic_non_ai'`). Passing `memo: null` to `assembleAndRenderDossierMarkdown` avoids AI token/dollar costs, eliminates latency and `ERR-AI-001`/`ERR-AI-003` failure modes on preview loads, and keeps `ADR-017` production AI provider selection cleanly decoupled.

### Q11 (Intermediate): How are concurrency and adversarial inputs tested in STEP-022B?

**Model Answer:**

1. **Concurrency (`tests/db/step-022b-dossiers.db.test.ts`):** Fires 6 concurrent `Promise.all` calls to `createOrReuseDossierSnapshotForUser` with the same `contentHash` against a real PostgreSQL pool and asserts exactly 1 `created: true` and 6 identical `dossier.id` (`version = 1`). It then fires 5 concurrent `createDossierSnapshot` calls with distinct hashes and asserts sequential versions `[3, 4, 5, 6, 7]`.
2. **Adversarial & boundary inputs (`packages/documents/src/preview/project-preview.test.ts`):** Tests `projectDossierFreePreview` with adversarial sensitivity driver names/values and full evidence items to verify zero leakage onto `DossierFreePreview`, verifies `unitContribution: null` preserves `null` and `'Unavailable'`, and verifies fail-closed errors when `SCENARIO_DISCLAIMER_TEXT` is missing.
